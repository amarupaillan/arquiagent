import "server-only";

import { randomUUID } from "node:crypto";

import type { Member } from "../auth/session";
import { PlanError } from "../plans/errors";
import type { Db } from "../plans/store";
import { type BringDeps, bringFromPortal, type BringStep, type Brought } from "./bring";

/**
 * Visitas a portales en curso. Demoran minutos y a veces piden un código: corren en el servidor y la
 * pantalla pregunta cómo van. Viven en memoria, como las lecturas de croquis (`lib/plans/jobs.ts`); si el
 * servidor se reinicia, la visita se pierde y la cuenta queda libre sola.
 */
export interface RunView {
  id: string;
  site: string;
  said: string;
  step: BringStep | "code" | "done" | "failed";
  /** Hasta cuándo se espera el código, si se está esperando. */
  codeUntil: string | null;
  result: Brought | null;
  problem: { code: string; message: string } | null;
}

interface Run extends RunView {
  answer: ((code: string) => void) | null;
}

export const CODE_MS = 3 * 60_000;

const KEY = Symbol.for("arquiagent.portal-runs");
const runs = ((globalThis as Record<symbol, unknown>)[KEY] ??= new Map()) as Map<string, Run>;
const keyOf = (member: Member, site: string): string => `${member.orgId} ${site}`;
const isOver = ({ step }: Run): boolean => step === "done" || step === "failed";

const view = ({ answer: _, ...run }: Run): RunView => run;

/** La última visita a ese portal, terminada o no. */
export const runOf = (member: Member, site: string): RunView | null => {
  const run = runs.get(keyOf(member, site));
  return run ? view(run) : null;
};

export function startRun(
  db: Db,
  member: Member,
  site: string,
  said: string,
  deps: BringDeps = {},
  codeMs = CODE_MS,
): RunView {
  const key = keyOf(member, site);
  const now = runs.get(key);
  if (now && !isOver(now)) {
    throw new PlanError(409, "BUSY", "Ya hay una búsqueda andando en ese portal.");
  }
  const run: Run = {
    id: randomUUID(),
    site,
    said,
    step: "opening",
    codeUntil: null,
    result: null,
    problem: null,
    answer: null,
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
  void bringFromPortal(db, member, site, said, { askCode, onStep }, deps).then(
    (result) => Object.assign(run, { step: "done", result }),
    (error: unknown) => {
      const known = error instanceof PlanError;
      if (!known) {
        // Solo el tipo: el mensaje puede traer algo del portal.
        const name = error instanceof Error ? error.name : "desconocido";
        console.error(JSON.stringify({ event: "portal_run_failed", name }));
      }
      const problem = known
        ? { code: error.code, message: error.message }
        : { code: "UNEXPECTED", message: "Algo falló. Vuelva a intentarlo." };
      Object.assign(run, { step: "failed", codeUntil: null, answer: null, problem });
    },
  );
  return view(run);
}

/** El código que le llegó a la persona. Se usa una vez y no se guarda. */
export function answerCode(member: Member, site: string, id: string, code: string): RunView {
  const run = runs.get(keyOf(member, site));
  if (!run || run.id !== id || !run.answer) {
    throw new PlanError(409, "NO_CODE", "El portal ya no está esperando un código.");
  }
  run.answer(code);
  return view(run);
}
