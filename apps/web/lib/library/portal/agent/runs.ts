import "server-only";

import { randomUUID } from "node:crypto";

import type { Member } from "../../../auth/session";
import { PlanError } from "../../../plans/errors";
import type { Db } from "../../../plans/store";
import { UNEXPECTED } from "../../../unexpected";
import type { Supplier } from "../../suppliers";
import type { Vault } from "../vault";
import { fetchFile } from "../../fetch-file";
import { textCarries, urlCarries } from "../leak";
import { type BringDeps, bringFromPortal, type BringStep, type Brought, inPortal } from "./bring";
import { newTour, tour, type Tour, type TourLimits } from "./tour";
import { writeTour } from "./tour-store";

/**
 * Visitas a portales en curso. Demoran minutos y a veces piden un código: corren en el servidor y la
 * pantalla pregunta cómo van. Viven en memoria, como las lecturas de croquis (`lib/plans/jobs.ts`); si el
 * servidor se reinicia, la visita se pierde.
 */
export interface ModelsRun {
  id: string;
  site: string;
  said: string;
  /** Recorre todo el portal, y no lo de un pedido. */
  whole: boolean;
  /** `stopped`: lo detuvo la persona. */
  step: BringStep | "code" | "done" | "stopped" | "failed";
  /** Hasta cuándo se espera el código, si se está esperando. */
  codeUntil: string | null;
  result: Brought | null;
  /** Quedó algo por mirar. */
  more: boolean;
  problem: { code: string; message: string } | null;
}

interface Run extends ModelsRun {
  answer: ((code: string | null) => void) | null;
  halt: AbortController;
  /** Se cumple cuando la visita terminó de verdad, con el navegador cerrado. */
  over: Promise<void>;
}

export const CODE_MS = 3 * 60_000;

const KEY = Symbol.for("arquiagent.portal-runs");
const runs = ((globalThis as Record<symbol, unknown>)[KEY] ??= new Map()) as Map<string, Run>;
/** De cada persona: la cuenta es suya, y el código le llega a ella. */
const keyOf = ({ orgId, userId }: Member, site: string): string => `${orgId} ${userId} ${site}`;
const isOver = ({ step }: Run): boolean =>
  step === "done" || step === "stopped" || step === "failed";

const view = ({
  id,
  site,
  said,
  whole,
  step,
  codeUntil,
  result,
  more,
  problem,
}: Run): ModelsRun => ({
  id,
  site,
  said,
  whole,
  step,
  codeUntil,
  result,
  more,
  problem,
});

export const isRunning = (member: Member, site: string): boolean => {
  const run = runs.get(keyOf(member, site));
  return run !== undefined && !isOver(run);
};

/** La última visita a ese portal, terminada o no. */
export const runOf = (member: Member, site: string): ModelsRun | null => {
  const run = runs.get(keyOf(member, site));
  return run ? view(run) : null;
};

/** Entradas por cuenta en 24 horas. Se cuentan mientras el servidor siga encendido. */
export const MAX_VISITS = 20;
const DAY_MS = 24 * 3_600_000;
const VISITS = Symbol.for("arquiagent.portal-visits");
const visits = ((globalThis as Record<symbol, unknown>)[VISITS] ??= new Map()) as Map<
  string,
  number[]
>;

type Who = { db: Db; member: Member; supplier: Supplier; vault: Vault };
type How = Parameters<typeof bringFromPortal>[2] & { signal: AbortSignal };

/** Busca los 3D de lo que se pidió. */
export const startRun = (
  who: Who,
  said: string,
  deps: BringDeps = {},
  codeMs = CODE_MS,
): ModelsRun =>
  begin(
    who,
    { said, whole: false },
    async (how) => ({ result: await bringFromPortal(who, said, how, deps) }),
    codeMs,
  );

export interface TourDeps extends BringDeps {
  limits?: TourLimits;
  robots?: (url: URL) => Promise<string | null>;
}

/** Recorre el portal entero, o sigue donde quedó. */
export const startTour = (
  who: Who,
  now: Tour | null,
  permission: string,
  deps: TourDeps = {},
  codeMs = CODE_MS,
): ModelsRun =>
  begin(
    who,
    { said: "", whole: true },
    async (how) => {
      const { member, supplier } = who;
      const { more } = await inPortal(who, how, deps, async ({ recipe, password, ...inside }) => {
        const start = recipe.start.flatMap((url) => inside.reach.open(url)?.href ?? []);
        const at = now ? { ...now, permission } : newTour([...new Set(start)], permission);
        return tour(
          who,
          {
            ...inside,
            recipe,
            signal: how.signal,
            leaks: (text) =>
              textCarries(text, password) ||
              (URL.canParse(text) && urlCarries(new URL(text), password)),
            robots: deps.robots ?? robotsAt,
            save: async (next) => {
              // Pase lo que pase en una página, la clave no llega al archivo.
              if (textCarries(JSON.stringify(next), password)) {
                throw new PlanError(
                  502,
                  "PORTAL",
                  "El portal mostró su clave en una página. Paré.",
                );
              }
              await writeTour(member, supplier.site, next);
            },
          },
          at,
          deps.limits,
        );
      });
      return { more };
    },
    codeMs,
  );

const robotsAt = async (url: URL): Promise<string | null> => {
  const bytes = await fetchFile(url.href, { max: 500_000 });
  return bytes && new TextDecoder().decode(bytes);
};

function begin(
  who: Who,
  about: Pick<ModelsRun, "said" | "whole">,
  work: (how: How) => Promise<Partial<Pick<ModelsRun, "result" | "more">>>,
  codeMs: number,
): ModelsRun {
  const { site } = who.supplier;
  const key = keyOf(who.member, site);
  const now = runs.get(key);
  if (now && !isOver(now)) {
    throw new PlanError(409, "BUSY", "Ya hay una búsqueda andando en ese portal.");
  }
  const today = (visits.get(key) ?? []).filter((at) => Date.now() - at < DAY_MS);
  if (today.length >= MAX_VISITS) {
    throw new PlanError(429, "LIMIT", "Ya se entró muchas veces hoy a ese portal. Siga mañana.");
  }
  visits.set(key, [...today, Date.now()]);
  const run: Run = {
    id: randomUUID(),
    site,
    ...about,
    more: false,
    step: "opening",
    codeUntil: null,
    result: null,
    problem: null,
    answer: null,
    halt: new AbortController(),
    over: Promise.resolve(),
  };
  runs.set(key, run);

  const askCode = (): Promise<string | null> =>
    new Promise((resolve) => {
      const done = (code: string | null): void => {
        clearTimeout(timer);
        Object.assign(run, { step: "signing_in", codeUntil: null, answer: null });
        resolve(code);
      };
      const timer = setTimeout(() => done(null), codeMs);
      Object.assign(run, {
        step: "code",
        codeUntil: new Date(Date.now() + codeMs).toISOString(),
        answer: done,
      });
    });
  const onStep = (step: BringStep): void => {
    run.step = step;
  };
  run.over = work({ askCode, onStep, signal: run.halt.signal }).then(
    (end) => {
      Object.assign(run, { step: "done", ...end });
    },
    (error: unknown) => {
      if (run.halt.signal.aborted) {
        Object.assign(run, { step: "stopped", codeUntil: null, answer: null });
        return;
      }
      const known = error instanceof PlanError;
      if (!known) {
        // Solo el tipo: el mensaje puede traer algo del portal.
        const name = error instanceof Error ? error.name : "desconocido";
        console.error(JSON.stringify({ event: "portal_run_failed", name }));
      }
      const problem = known
        ? { code: error.code, message: error.message }
        : { code: "UNEXPECTED", message: UNEXPECTED };
      Object.assign(run, { step: "failed", codeUntil: null, answer: null, problem });
    },
  );
  return view(run);
}

/** Lo detiene. Lo que alcanzó a guardar queda en la librería. */
export function haltRun(member: Member, site: string): void {
  const run = runs.get(keyOf(member, site));
  if (!run || isOver(run)) return;
  run.halt.abort();
  // Si estaba esperando un código, no lo espera más.
  run.answer?.(null);
}

/** La detiene y espera a que suelte la cuenta: después se puede cambiar o quitar. */
export async function endRun(member: Member, site: string): Promise<void> {
  haltRun(member, site);
  await runs.get(keyOf(member, site))?.over;
}

/** El código que le llegó a la persona. Se usa una vez y no se guarda. */
export function answerCode(member: Member, site: string, id: string, code: string): ModelsRun {
  const run = runs.get(keyOf(member, site));
  if (!run || run.id !== id || !run.answer) {
    throw new PlanError(409, "NO_CODE", "El portal ya no está esperando un código.");
  }
  run.answer(code);
  return view(run);
}
