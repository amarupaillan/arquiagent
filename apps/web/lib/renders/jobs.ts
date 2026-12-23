import { createHash, randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { readPlan } from "@arquiagent/plan-contract";
import { canonicalJson, type Doc } from "@arquiagent/plan-core";
import { z } from "zod";

import { type PhotoPlace, PhotosFull, type PhotoStore } from "../photos/store.ts";
import { PhotoFacts } from "../photos/types.ts";
import type { RenderBudget } from "./budget.ts";
import type { BundleOrder } from "./bundle.ts";
import { EngineBusy, EngineError, type RenderEngine } from "./engine.ts";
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
  readonly code: "OVER_BUDGET" | "TOO_MANY" | "FULL";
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
});
type Stored = z.infer<typeof Stored>;

const Asked = z.object({ order: RenderOrder, plan: z.unknown() });

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const JOB_ID = /^\d{8}T\d{6}-[0-9a-f]{8}$/;
const MOST_ACTIVE = 3;
/** Los que se muestran y se guardan de cada plano. */
const KEPT = 20;
const MAX_PHOTOS_MESSAGE = "Este plano ya tiene 200 fotos guardadas. Borre alguna.";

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
  /** Cuánto se lo espera antes de darlo por perdido. */
  patience?: number;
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
  const { now = () => new Date(), every = 5_000, patience = 60 * 60_000 } = parts;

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
    await writeFile(`${file}.next`, JSON.stringify(job, null, 1));
    await rename(`${file}.next`, file);
    return job;
  };
  /** Lo cambia solo si sigue en curso: lo que se canceló no vuelve. */
  const update = (place: PhotoPlace, id: string, change: Partial<Stored>): Promise<Stored | null> =>
    alone(`${place.planId} ${id}`, async () => {
      const job = await read(place, id);
      return job && isActive(job) ? write(place, { ...job, ...change }) : null;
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
    usd: number,
  ): Promise<void> => {
    const ended = await update(place, job.id, change);
    if (!ended) return;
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
      const { scene, camera } = order;
      const { samples } = engine;
      block = await bundle({ plan, scene, camera, width, height, samples, models });
    } catch (error) {
      report("render_bundle_failed", error);
      await fail(place, job, "No pude preparar la escena de este plano.", 0);
      return null;
    }
    for (;;) {
      // Se canceló mientras se preparaba: no se manda.
      if (!(await update(place, job.id, { state: "queued" }))) return null;
      try {
        const call = await engine.start(block);
        if (await update(place, job.id, { call })) return call;
        await engine.cancel(call);
        return null;
      } catch (error) {
        if (error instanceof EngineBusy) {
          await pause(every);
          continue;
        }
        report("render_send_failed", error);
        const refused = error instanceof EngineError && error.status < 500;
        const message =
          refused && (error.status === 401 || error.status === 403)
            ? "Modal no aceptó la llave. Avísele a Amaru."
            : "No pude mandar el render. Revise internet y vuelva a intentarlo.";
        // Si no se sabe si llegó, cuenta como si hubiera costado lo más que puede.
        await fail(place, job, message, refused ? 0 : job.most);
        return null;
      }
    }
  };

  const follow = async (place: PhotoPlace, job: Stored, call: string): Promise<void> => {
    const deadline = Date.parse(job.at) + patience;
    for (;;) {
      const current = await read(place, job.id);
      if (!current || !isActive(current)) return;
      try {
        const seen = await engine.check(call);
        if (seen.state === "failed") return await fail(place, job, seen.reason, job.most);
        if (seen.state === "ready") return await keep(place, job, seen);
        if (seen.state !== current.state) await update(place, job.id, { state: seen.state });
      } catch (error) {
        // Sin internet por un rato: el render sigue allá.
        report("render_check_failed", error);
      }
      if (now().getTime() > deadline) {
        await engine.cancel(call).catch(() => undefined);
        return fail(place, job, "Demoró demasiado y lo detuve.", job.most);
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
    const { scene, camera } = asked.data.order;
    const { revision, version, width, height } = job;
    try {
      const facts = PhotoFacts.parse({
        ...{ revision, version, width, height, samples: engine.samples, camera },
        render: { engine: engine.name, seconds: Math.round(seconds), usd: round(usd) },
      });
      // Se canceló justo al terminar: no se guarda.
      if (!(await update(place, job.id, { state: "rendering" }))) return;
      const photo = await photos.save(place, { image, plan: plan.plan as Doc, scene, facts });
      await end(place, job, { state: "ready", photo: photo.id }, usd);
    } catch (error) {
      report("render_save_failed", error);
      const full = error instanceof PhotosFull;
      await fail(place, job, full ? MAX_PHOTOS_MESSAGE : "No pude guardar la foto.", usd);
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
            fail(
              place,
              job,
              "La app se reinició mientras lo mandaba. Pídalo de nuevo.",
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
        const { revision, scene, camera, size } = order;
        const { width, height } = pixelsOf(size, order.aspect, engine.biggest);
        const { materials } = scene;
        const key = createHash("sha256")
          .update(canonicalJson({ revision, materials, camera, width, height, by: engine.name }))
          .digest("hex");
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
        const at = now();
        const stamp = at.toISOString().replace(/[-:]/g, "").slice(0, 15);
        const job: Stored = {
          id: `${stamp}-${randomBytes(4).toString("hex")}`,
          at: at.toISOString(),
          state: "preparing",
          engine: engine.name,
          ...{ revision, version, width, height, key },
          most: engine.most[size],
        };
        const folder = join(folderOf(place), job.id);
        await mkdir(join(folder, "modelos"), { recursive: true });
        let models: BundleOrder["models"];
        try {
          models = await asked.models(join(folder, "modelos"));
          await writeFile(join(folder, "pedido.json"), JSON.stringify({ order, plan }));
          const entry = { job: job.id, org: place.orgId, plan: place.planId, usd: job.most };
          if (!(await budget.reserve(entry))) {
            throw new RenderRefused(
              "OVER_BUDGET",
              `Con este render se podría pasar el tope de USD ${capUsd} al mes. No lo mandé.`,
            );
          }
          await write(place, job);
        } catch (error) {
          await rm(folder, { recursive: true, force: true });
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
      if (isActive(job)) {
        // Lo que alcanzó a correr se paga y no se sabe cuánto fue: cuenta lo más que puede costar.
        const sent = job.state !== "preparing";
        await end(place, job, { state: "cancelled" }, sent ? job.most : 0);
        if (job.call !== undefined) {
          await engine.cancel(job.call).catch((error: unknown) => {
            report("render_cancel_failed", error);
          });
        }
      }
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
