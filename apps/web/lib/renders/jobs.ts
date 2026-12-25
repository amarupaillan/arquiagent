import { createHash, randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { readPlan } from "@arquiagent/plan-contract";
import { canonicalJson, type Doc } from "@arquiagent/plan-core";
import { sceneOf } from "@arquiagent/scene-core";
import { z } from "zod";

import { MAX_PHOTOS, type PhotoPlace, PhotosFull, type PhotoStore } from "../photos/store.ts";
import { PhotoFacts } from "../photos/types.ts";
import type { RenderBudget } from "./budget.ts";
import type { BundleOrder } from "./bundle.ts";
import { EngineBusy, EngineError, EngineMismatch, type RenderEngine } from "./engine.ts";
import { isActive, pixelsOf, RenderJob, RenderOrder } from "./types.ts";

/**
 * Los renders realistas, desde que se confirman hasta que su foto queda guardada. Cada uno es una
 * carpeta en este computador, así la app puede apagarse y seguir después donde iba:
 *
 *   <carpeta>/trabajos-render/<organización>/<plano>/<render>/estado.json, pedido.json
 */
export interface RenderDesk {
  /**
   * Lo deja andando y vuelve al tiro. `again`: ya había uno igual, en camino o listo, y no se manda
   * otro. `models`: baja los 3D de la librería a esa carpeta; se espera, porque usa la sesión.
   */
  order(place: PhotoPlace, asked: NewRender): Promise<{ job: RenderJob; again: boolean }>;
  /** Los de un plano, el más nuevo primero. */
  list(place: PhotoPlace): Promise<RenderJob[]>;
  /** Los que siguen en camino o no resultaron, de varios planos, el más nuevo primero. */
  open(
    orgId: string,
    planIds: readonly string[],
  ): Promise<Array<{ planId: string; job: RenderJob }>>;
  /** null: no existe. */
  cancel(place: PhotoPlace, id: string): Promise<RenderJob | null>;
  /** Para las pruebas: espera a que no quede nada andando. */
  settled(): Promise<void>;
}

export interface NewRender {
  order: RenderOrder;
  plan: Doc;
  version: number;
  models: (folder: string) => Promise<BundleOrder["models"]>;
}

/** No se manda. El código es para la pantalla y el mensaje para la persona. */
export class RenderRefused extends Error {
  /** `MODEL_MISSING`: se puede mandar igual, si acepta la forma simple (`plain_models`). */
  readonly code: "OVER_BUDGET" | "TOO_MANY" | "FULL" | "MODEL_MISSING" | "TOO_BIG";
  constructor(code: RenderRefused["code"], message: string) {
    super(message);
    this.name = "RenderRefused";
    this.code = code;
  }
}

const Stored = RenderJob.extend({
  /** Pedidos iguales tienen la misma. */
  key: z.string(),
  /** Con qué se pregunta por él. Falta mientras no se ha mandado. */
  call: z.string().optional(),
  most: z.number(),
  /** Con qué nombre lo conoce el motor: el mismo nombre no se calcula dos veces. */
  ticket: z.string().optional(),
  /** Terminó sin que se supiera si el motor lo recibió. El próximo igual usa su mismo nombre. */
  unsure: z.boolean().optional(),
  /** Cuándo se mandó. */
  sent: z.string().optional(),
  /** Desde cuándo está como está. */
  since: z.string().optional(),
});
type Stored = z.infer<typeof Stored>;

const Asked = z.object({ order: RenderOrder, plan: z.unknown() });

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const JOB_ID = /^\d{8}T\d{6}-[0-9a-f]{8}$/;
/** Cambia cuando la misma escena sale distinta: las fotos de antes no cuentan como la misma. */
const LOOK = 2;
const MOST_ACTIVE = 3;
/** Los que se muestran y se guardan de cada plano. */
const KEPT = 20;
const FULL_MESSAGE = `Este plano ya tiene ${MAX_PHOTOS} fotos, que es lo más que se guarda. Avísele a Amaru.`;
/** Cuántas veces se manda antes de darlo por perdido. */
const TRIES = 3;
/** Sin una sola respuesta en este tiempo, se da por perdido. */
const SILENCE_MS = 24 * 60 * 60_000;
/** En Modal se corta a los 7 minutos, y en este computador a los 20. */
const PATIENCE_MS = 30 * 60_000;
/**
 * El tercero de la fila espera a dos, de hasta 14 minutos cada uno. Más que esto es que el motor no
 * logra partir: Modal lo intentaría sin fin, y cada intento se paga.
 */
const QUEUE_MS = 45 * 60_000;

export interface DeskParts {
  root: string;
  engine: RenderEngine;
  photos: PhotoStore;
  budget: RenderBudget;
  capUsd: number;
  bundle: (order: BundleOrder) => Promise<Uint8Array>;
  now?: () => Date;
  /** Cada cuánto se pregunta cómo va. */
  every?: number;
  /** Cuánto puede llevar calculándose. */
  patience?: number;
  /** Cuánto puede llevar en la cola. */
  queue?: number;
  /** Cuánto se espera al motor si no contesta nada. */
  silence?: number;
}

/** Los que este proceso está siguiendo. Los demás activos quedaron de antes de un reinicio. */
const KEY = Symbol.for("arquiagent.renders.following");
const following = (): Map<string, Promise<void>> => {
  const shared = globalThis as Record<symbol, unknown>;
  shared[KEY] ??= new Map<string, Promise<void>>();
  return shared[KEY] as Map<string, Promise<void>>;
};

export function createRenderDesk(parts: DeskParts): RenderDesk {
  const { root, engine, photos, budget, capUsd, bundle } = parts;
  const {
    now = () => new Date(),
    every = 5_000,
    patience = PATIENCE_MS,
    queue = QUEUE_MS,
    silence = SILENCE_MS,
  } = parts;

  const folderOf = ({ orgId, planId }: PhotoPlace): string => {
    if (!UUID.test(orgId) || !UUID.test(planId)) throw new Error("render place is not an id");
    return join(root, "trabajos-render", orgId.toLowerCase(), planId.toLowerCase());
  };
  const fileOf = (place: PhotoPlace, id: string, name: string): string =>
    join(folderOf(place), id, name);
  const read = async (place: PhotoPlace, id: string): Promise<Stored | null> => {
    if (!JOB_ID.test(id)) return null;
    const raw = await jsonIn(fileOf(place, id, "estado.json"));
    const job = Stored.safeParse(raw);
    return job.success ? job.data : null;
  };
  const write = async (place: PhotoPlace, job: Stored): Promise<Stored> => {
    const file = fileOf(place, job.id, "estado.json");
    await writeFile(`${file}.next`, JSON.stringify(job, null, 1), PRIVATE);
    await rename(`${file}.next`, file);
    return job;
  };
  /**
   * Lo cambia solo si sigue en curso: lo que se canceló no vuelve. Devuelve cómo estaba, leído en el
   * mismo turno.
   */
  const update = (place: PhotoPlace, id: string, change: Partial<Stored>): Promise<Stored | null> =>
    alone(`${place.planId} ${id}`, async () => {
      const job = await read(place, id);
      if (!job || !isActive(job)) return null;
      const moved = change.state !== undefined && change.state !== job.state;
      await write(place, { ...job, ...(moved ? { since: now().toISOString() } : {}), ...change });
      return job;
    });
  const all = async (place: PhotoPlace): Promise<Stored[]> => {
    const names = await readdir(folderOf(place)).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    const ids = names.filter((name) => JOB_ID.test(name)).sort();
    const jobs = await Promise.all(ids.reverse().map((id) => read(place, id)));
    // El nombre solo llega al segundo.
    return jobs.filter((job) => job !== null).sort(newestFirst);
  };

  const end = async (
    place: PhotoPlace,
    job: Stored,
    change: Pick<Stored, "state"> & Partial<Stored>,
    /** Puede depender de cómo iba al terminar. */
    cost: number | ((was: Stored) => number | Promise<number>),
  ): Promise<void> => {
    const was = await update(place, job.id, change);
    if (!was) return;
    const usd = typeof cost === "number" ? cost : await cost(was);
    await budget.settle({ job: job.id, org: place.orgId, plan: place.planId, usd });
    // Lo que se pidió ya quedó con la foto, o ya no sirve.
    await rm(fileOf(place, job.id, "pedido.json"), { force: true });
    await rm(fileOf(place, job.id, "modelos"), { recursive: true, force: true });
  };
  const fail = (place: PhotoPlace, job: Stored, message: string, usd: number): Promise<void> =>
    end(place, job, { state: "failed", message }, usd);

  /** Arma la escena y la manda. null: ya no hay nada que seguir. */
  const send = async (
    place: PhotoPlace,
    job: Stored,
    order: RenderOrder,
    plan: Doc,
    models: BundleOrder["models"],
  ): Promise<string | null> => {
    let block: Uint8Array;
    try {
      const { width, height } = job;
      const { camera } = order;
      const scene = sceneOf(plan, place.planId);
      const samples = engine.samples[order.size];
      block = await bundle({ plan, scene, camera, width, height, samples, models });
    } catch (error) {
      report("render_bundle_failed", error);
      await fail(place, job, "No pude preparar la escena de este plano.", 0);
      return null;
    }
    const ticket = job.ticket ?? job.id;
    for (let tries = 1; ;) {
      // Se canceló mientras se preparaba: no se manda.
      if (!(await update(place, job.id, { state: "queued" }))) return null;
      const sent = now().toISOString();
      try {
        const call = await engine.start(block, ticket);
        if (await update(place, job.id, { call, sent })) return call;
        await engine.cancel(call);
        return null;
      } catch (error) {
        if (error instanceof EngineBusy) {
          await pause(every);
          continue;
        }
        report("render_send_failed", error);
        if (error instanceof EngineMismatch) {
          const message =
            "No mandé la foto: el programa que las hace en Modal no es el de esta versión de la app, y podría costar más. Avísele a Amaru.";
          // Si antes se perdió una respuesta, no se sabe si ese llegó.
          await fail(place, job, message, tries > 1 ? job.most : 0);
          return null;
        }
        if (error instanceof EngineError && error.status < 500) {
          const key = error.status === 401 || error.status === 403;
          const what = key ? "Modal no aceptó la llave." : "Modal no aceptó esta escena.";
          await fail(place, job, `${what} Avísele a Amaru.`, 0);
          return null;
        }
        // Se puede haber perdido solo la respuesta. Con el mismo nombre, no se calcula dos veces.
        if ((tries += 1) <= TRIES) {
          await pause(every);
          continue;
        }
        const message = "No pude mandar el render. Revise internet y vuelva a intentarlo.";
        // No se sabe si llegó: cuenta como si hubiera costado lo más que puede.
        await end(place, job, { state: "failed", message, unsure: true }, job.most);
        return null;
      }
    }
  };

  const follow = async (place: PhotoPlace, job: Stored, call: string): Promise<void> => {
    let silent: number | null = null;
    for (;;) {
      const current = await read(place, job.id);
      if (!current || !isActive(current)) return;
      try {
        const seen = await engine.check(call);
        if (seen.state === "failed") return await fail(place, job, seen.reason, job.most);
        if (seen.state === "ready") return await keep(place, job, seen);
        silent = null;
        if (seen.state !== current.state) await update(place, job.id, { state: seen.state });
        else {
          const waited = now().getTime() - Date.parse(current.since ?? current.at);
          if (waited > (seen.state === "queued" ? queue : patience)) {
            await engine.cancel(call).catch(() => undefined);
            return await fail(place, job, "Demoró demasiado y lo detuve.", job.most);
          }
        }
      } catch (error) {
        // Sin internet por un rato: el render sigue allá, y puede que ya esté pagado y listo.
        report("render_check_failed", error);
        silent ??= now().getTime();
        if (now().getTime() - silent > silence) {
          return fail(place, job, "Hace un día que Modal no contesta. Avísele a Amaru.", job.most);
        }
      }
      await pause(every);
    }
  };

  const keep = async (
    place: PhotoPlace,
    job: Stored,
    { image, seconds, usd }: { image: Uint8Array; seconds: number; usd: number },
  ): Promise<void> => {
    const asked = Asked.safeParse(await jsonIn(fileOf(place, job.id, "pedido.json")));
    const plan = asked.success ? readPlan(asked.data.plan) : null;
    if (!asked.success || !plan?.ok) return fail(place, job, "Se perdió el pedido.", usd);
    const { camera, size } = asked.data.order;
    const scene = sceneOf(plan.plan, place.planId);
    const { revision, version, width, height } = job;
    try {
      const facts = PhotoFacts.parse({
        ...{ revision, version, width, height, samples: engine.samples[size], camera },
        render: { engine: engine.name, seconds: Math.round(seconds), usd: round(usd) },
      });
      // Se canceló justo al terminar: no se guarda.
      if (!(await update(place, job.id, { state: "rendering" }))) return;
      const photo = await photos.save(place, { image, plan: plan.plan as Doc, scene, facts });
      await end(place, job, { state: "ready", photo: photo.id }, usd);
    } catch (error) {
      report("render_save_failed", error);
      const full = error instanceof PhotosFull;
      await fail(place, job, full ? FULL_MESSAGE : "No pude guardar la foto.", usd);
    }
  };

  const track = (place: PhotoPlace, job: Stored, work: () => Promise<void>): void => {
    const key = `${place.planId} ${job.id}`;
    if (following().has(key)) return;
    const done = work()
      .catch((error: unknown) => report("render_track_failed", error))
      .finally(() => following().delete(key));
    following().set(key, done);
  };
  /** Los que quedaron en curso cuando la app se apagó. */
  const resume = (place: PhotoPlace, jobs: readonly Stored[]): void => {
    for (const job of jobs) {
      if (!isActive(job)) continue;
      const { call } = job;
      track(place, job, () =>
        call === undefined
          ? // Se apagó antes de saber si había salido.
            end(
              place,
              job,
              {
                state: "failed",
                message: "La app se reinició mientras lo mandaba. Pídalo de nuevo.",
                unsure: job.state !== "preparing",
              },
              job.state === "preparing" ? 0 : job.most,
            )
          : follow(place, job, call),
      );
    }
  };

  return {
    order: (place, asked) =>
      alone(`order ${place.orgId}`, async () => {
        const { order, plan, version } = asked;
        const before = await all(place);
        resume(place, before);
        const { revision, camera, size } = order;
        const { width, height } = pixelsOf(size, order.aspect, engine.biggest);
        const { materials } = sceneOf(plan, place.planId);
        const plain = order.plain_models ? { plain: true } : {};
        const same = {
          revision,
          materials,
          camera,
          width,
          height,
          by: engine.name,
          look: LOOK,
          ...plain,
        };
        const key = createHash("sha256").update(canonicalJson(same)).digest("hex");
        for (const old of before) {
          if (old.key !== key) continue;
          const there = old.photo !== undefined && (await photos.image(place, old.photo)) !== null;
          if (isActive(old) || (old.state === "ready" && there)) {
            return { job: shown(old), again: true };
          }
        }
        if (before.filter(isActive).length >= MOST_ACTIVE) {
          throw new RenderRefused("TOO_MANY", "Ya hay tres renders en camino. Espere uno.");
        }
        // Antes de pagar: una foto que no cabe se perdería.
        if ((await photos.list(place)).length + before.filter(isActive).length >= MAX_PHOTOS) {
          throw new RenderRefused("FULL", FULL_MESSAGE);
        }
        const at = now();
        const stamp = at.toISOString().replace(/[-:]/g, "").slice(0, 15);
        const id = `${stamp}-${randomBytes(4).toString("hex")}`;
        const lost = before.find((old) => old.key === key);
        const job: Stored = {
          id,
          at: at.toISOString(),
          state: "preparing",
          engine: engine.name,
          ...{ revision, version, width, height, key },
          most: engine.most[size],
          ticket: (lost?.unsure ? lost.ticket : undefined) ?? id,
        };
        const folder = join(folderOf(place), job.id);
        await mkdir(join(folder, "modelos"), { recursive: true, mode: 0o700 });
        const entry = { job: job.id, org: place.orgId, plan: place.planId, usd: job.most };
        let reserved = false;
        let models: BundleOrder["models"];
        try {
          reserved = await budget.reserve(entry);
          if (!reserved) {
            throw new RenderRefused(
              "OVER_BUDGET",
              `Con este render se podría pasar el tope de USD ${capUsd} al mes. No lo mandé.`,
            );
          }
          models = await asked.models(join(folder, "modelos"));
          const file = join(folder, "pedido.json");
          await writeFile(file, JSON.stringify({ order, plan }), PRIVATE);
          await write(place, job);
        } catch (error) {
          await rm(folder, { recursive: true, force: true });
          if (reserved) await budget.settle({ ...entry, usd: 0 });
          throw error;
        }
        track(place, job, async () => {
          const call = await send(place, job, order, plan, models);
          if (call !== null) await follow(place, job, call);
        });
        // Los viejos ya cumplieron: sus fotos están aparte.
        for (const old of before.filter((item) => !isActive(item)).slice(KEPT)) {
          await rm(join(folderOf(place), old.id), { recursive: true, force: true });
        }
        return { job: shown(job), again: false };
      }),
    async list(place) {
      const jobs = await all(place);
      resume(place, jobs);
      return jobs.slice(0, KEPT).map(shown);
    },
    async open(orgId, planIds) {
      const found = await Promise.all(
        planIds.map(async (planId) => {
          const place = { orgId, planId };
          const jobs = await all(place);
          resume(place, jobs);
          // De los que no resultaron importa el último: los de antes ya se vieron.
          return jobs
            .filter((job, i) => isActive(job) || (i === 0 && job.state === "failed"))
            .map((job) => ({ planId, job: shown(job) }));
        }),
      );
      return found.flat().sort((a, b) => newestFirst(a.job, b.job));
    },
    async cancel(place, id) {
      const job = await read(place, id);
      if (!job) return null;
      await end(place, job, { state: "cancelled" }, async (was) => {
        if (was.state === "preparing") return 0;
        // Va saliendo: no se sabe si llegó.
        if (was.call === undefined || was.sent === undefined) return was.most;
        try {
          await engine.cancel(was.call);
        } catch (error) {
          report("render_cancel_failed", error);
          return was.most;
        }
        // No puede haber corrido más que lo que pasó desde que se mandó.
        const seconds = Math.max(0, now().getTime() - Date.parse(was.sent)) / 1000;
        return Math.min(was.most, engine.cost(seconds));
      });
      const after = await read(place, id);
      return after && shown(after);
    },
    async settled() {
      while (following().size > 0) await Promise.all(following().values());
    },
  };
}

const shown = (job: Stored): RenderJob => RenderJob.parse(job);
const newestFirst = (a: Pick<RenderJob, "at">, b: Pick<RenderJob, "at">): number =>
  a.at === b.at ? 0 : a.at < b.at ? 1 : -1;
const round = (usd: number): number => Math.round(usd * 10_000) / 10_000;
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** El pedido lleva el plano entero: solo lo lee la cuenta que corre la app. */
const PRIVATE = { mode: 0o600 } as const;

/** Sin nada del plano ni de la llave: solo qué falló. */
function report(event: string, error: unknown): void {
  const name = error instanceof Error ? error.name : "desconocido";
  const status = error instanceof EngineError ? { status: error.status } : {};
  console.error(JSON.stringify({ event, name, ...status }));
}

async function jsonIn(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return null;
  }
}

const LOCKS = Symbol.for("arquiagent.renders.locks");
/** De a uno por nombre, en todo el proceso. */
function alone<T>(name: string, work: () => Promise<T>): Promise<T> {
  const shared = globalThis as Record<symbol, unknown>;
  const locks = (shared[LOCKS] ??= new Map()) as Map<string, Promise<unknown>>;
  const next = (locks.get(name) ?? Promise.resolve()).then(work, work);
  const quiet = next.catch(() => undefined);
  locks.set(name, quiet);
  void quiet.then(() => {
    if (locks.get(name) === quiet) locks.delete(name);
  });
  return next;
}
