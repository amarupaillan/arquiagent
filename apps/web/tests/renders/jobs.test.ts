import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Doc } from "@arquiagent/plan-core";
import { sceneOf } from "@arquiagent/scene-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createPhotoStore } from "../../lib/photos/store.ts";
import { createRenderBudget } from "../../lib/renders/budget.ts";
import {
  EngineBusy,
  EngineError,
  EngineMismatch,
  type Progress,
  type RenderEngine,
} from "../../lib/renders/engine.ts";
import { createRenderDesk, type DeskParts, RenderRefused } from "../../lib/renders/jobs.ts";
import type { RenderOrder } from "../../lib/renders/types.ts";
import { kitchen } from "../understand/fixture.ts";

const ORG = "11111111-1111-4111-8111-111111111111";
const PLAN = "33333333-3333-4333-8333-333333333333";
const REVISION = "44444444-4444-4444-8444-444444444444";
const place = { orgId: ORG, planId: PLAN };
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);
const spot = { x: 1, y: 1.5, z: 2 };
const done: Progress = { state: "ready", image: JPEG, seconds: 100, usd: 0.1 };

const asked = (more: Partial<RenderOrder> = {}, plan: Doc = kitchen()) => ({
  order: {
    revision: REVISION,
    camera: { position: spot, target: { ...spot, x: 3 }, lens: 24 },
    size: "normal",
    aspect: 1.5,
    ...more,
  } satisfies RenderOrder,
  plan,
  version: 3,
  models: async () => [],
});
/** El plano con ese piso. */
const finished = (material: string): Doc => ({
  ...kitchen(),
  finishes: { "sp1:floor": { material } },
});

/** Un motor de mentira: dice lo que se le ponga en `says`, en orden, y repite lo último. */
function engine(more: Partial<RenderEngine> = {}, says: Array<Progress | Error> = [done]) {
  const calls = { started: 0, cancelled: [] as string[], tickets: [] as string[] };
  const fake: RenderEngine = {
    name: "modal",
    most: { borrador: 0.4, normal: 0.4, grande: 0.4 },
    biggest: 3840,
    samples: { borrador: 16, normal: 64, grande: 64 },
    cost: (seconds) => 0.01 + seconds * 0.001,
    start: async (_bundle, ticket) => {
      calls.tickets.push(ticket);
      return `fc-${(calls.started += 1)}`;
    },
    check: async () => {
      const next = says.length > 1 ? says.shift() : says[0];
      if (next instanceof Error) throw next;
      return next as Progress;
    },
    cancel: async (id) => void calls.cancelled.push(id),
    ...more,
  };
  return { fake, calls };
}

let root = "";
const desk = (fake: RenderEngine, more: Partial<DeskParts> = {}) => {
  const capUsd = 10;
  return createRenderDesk({
    root,
    engine: fake,
    photos: createPhotoStore(root),
    budget: createRenderBudget(root, more.capUsd ?? capUsd),
    capUsd,
    bundle: async () => new Uint8Array([1]),
    every: 1,
    ...more,
  });
};
const spent = () => createRenderBudget(root, 10).spent();
const until = async (true_: () => boolean | Promise<boolean>): Promise<void> => {
  await vi.waitFor(async () => expect(await true_()).toBe(true));
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "renders-"));
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

describe("un render confirmado", () => {
  it("contesta al tiro y la foto queda guardada con su plano, su maqueta y lo que costó", async () => {
    const { fake } = engine({}, [{ state: "queued" }, { state: "rendering" }, done]);
    const mine = desk(fake);
    const plan = finished("porcelanato");
    const { job, again } = await mine.order(place, asked({}, plan));
    expect(again).toBe(false);
    expect(job).toMatchObject({ state: "preparing", version: 3, width: 1920, height: 1280 });
    // Lo de adentro no sale a la pantalla.
    expect(Object.keys(job)).not.toContain("key");

    await mine.settled();
    const [after] = await mine.list(place);
    expect(after).toMatchObject({ id: job.id, state: "ready" });
    const photo = await createPhotoStore(root).open(place, after?.photo ?? "");
    expect(photo?.photo).toMatchObject({
      revision: REVISION,
      width: 1920,
      render: { engine: "modal", seconds: 100, usd: 0.1 },
    });
    expect(photo?.scene).toEqual(sceneOf(plan, PLAN));
    expect(photo?.scene?.materials).toEqual(plan.finishes);
    expect(photo?.plan).toEqual(plan);
    expect(await spent()).toBeCloseTo(0.1);
    // Ya no hace falta: quedó con la foto.
    expect(existsSync(join(root, "trabajos-render", ORG, PLAN, job.id, "pedido.json"))).toBe(false);
  });

  it("el mismo pedido no se paga dos veces, ni en camino, ni listo, ni si llegan juntos", async () => {
    const { fake, calls } = engine();
    const mine = desk(fake);
    const [a, b] = await Promise.all([mine.order(place, asked()), mine.order(place, asked())]);
    expect([a.again, b.again]).toEqual([false, true]);
    expect(b.job.id).toBe(a.job.id);
    await mine.settled();
    expect((await mine.order(place, asked())).job.photo).toBeDefined();
    expect(calls.started).toBe(1);
    // Con otro piso ya es otro.
    const other = await mine.order(place, asked({}, finished("roble")));
    expect(other.again).toBe(false);
    await mine.settled();
    expect(calls.started).toBe(2);
  });

  it("el borrador va con sus rayos y no vale por la foto", async () => {
    const { fake, calls } = engine();
    const mine = desk(fake);
    const draft = await mine.order(place, asked({ size: "borrador" }));
    await mine.settled();
    const [made] = await mine.list(place);
    const saved = await createPhotoStore(root).open(place, made?.photo ?? "");
    expect(saved?.photo).toMatchObject({ width: 960, samples: 16 });
    const photo = await mine.order(place, asked());
    expect([draft.again, photo.again]).toEqual([false, false]);
    await mine.settled();
    expect(calls.started).toBe(2);
  });

  it("uno que no resultó sí se puede volver a pedir", async () => {
    const { fake, calls } = engine({}, [{ state: "failed", reason: "Se cayó." }, done]);
    const mine = desk(fake);
    await mine.order(place, asked());
    await mine.settled();
    expect(await mine.list(place)).toMatchObject([{ state: "failed", message: "Se cayó." }]);
    expect((await mine.order(place, asked())).again).toBe(false);
    await mine.settled();
    expect(calls.started).toBe(2);
  });

  it("no pide más grande de lo que el motor puede", async () => {
    const { fake } = engine({ biggest: 1280 });
    const { job } = await desk(fake).order(place, asked({ size: "grande" }));
    expect(job.width).toBe(1280);
    await desk(fake).settled();
  });

  it("espera hasta tres en camino por plano", async () => {
    const { fake } = engine({}, [{ state: "rendering" }]);
    const mine = desk(fake);
    const jobs = [];
    for (const material of ["roble", "nogal", "pino"]) {
      jobs.push((await mine.order(place, asked({}, finished(material)))).job);
    }
    await expect(mine.order(place, asked())).rejects.toMatchObject({ code: "TOO_MANY" });
    for (const { id } of jobs) await mine.cancel(place, id);
    await mine.settled();
  });
});

describe("el tope de gasto", () => {
  it("no manda uno que podría pasarlo, y no queda nada del pedido", async () => {
    const { fake, calls } = engine();
    const mine = desk(fake, { capUsd: 0.5 });
    await mine.order(place, asked());
    await mine.settled();
    // Van 0,10 gastados: otro podría costar 0,40 y cabe justo. El tercero ya no.
    await mine.order(place, asked({}, finished("roble")));
    await mine.settled();
    const refused = mine.order(place, asked({}, finished("nogal")));
    await expect(refused).rejects.toBeInstanceOf(RenderRefused);
    await expect(refused).rejects.toMatchObject({ code: "OVER_BUDGET" });
    expect(calls.started).toBe(2);
    expect(await mine.list(place)).toHaveLength(2);
  });

  it("lo que está en camino cuenta con lo más que puede costar", async () => {
    const { fake } = engine({}, [{ state: "rendering" }]);
    const mine = desk(fake, { capUsd: 0.5 });
    const { job } = await mine.order(place, asked());
    expect(await spent()).toBeCloseTo(0.4);
    await expect(mine.order(place, asked({}, finished("roble")))).rejects.toMatchObject({
      code: "OVER_BUDGET",
    });
    await mine.cancel(place, job.id);
    await mine.settled();
  });

  it("si no llegó a mandarse no cuesta; si no se sabe, cuenta lo más caro", async () => {
    const cases: Array<[Error, number, RegExp]> = [
      [new EngineError(401), 0, /llave/],
      [new EngineError(422), 0, /no aceptó esta escena/],
      [new EngineError(502), 0.4, /No pude mandar/],
      [new TypeError("fetch failed"), 0.4, /No pude mandar/],
    ];
    let total = 0;
    for (const [i, [error, usd, message]] of cases.entries()) {
      const { fake } = engine({ start: async () => Promise.reject(error) });
      const mine = desk(fake);
      await mine.order(place, asked({ aspect: 1 + i / 10 }));
      await mine.settled();
      expect((await mine.list(place))[0]?.message).toMatch(message);
      expect(await spent()).toBeCloseTo((total += usd));
    }
  });

  it("si la escena no se pudo armar, no se manda ni cuesta", async () => {
    const { fake, calls } = engine();
    const mine = desk(fake, { bundle: async () => Promise.reject(new Error("x")) });
    await mine.order(place, asked());
    await mine.settled();
    expect(await mine.list(place)).toMatchObject([{ state: "failed" }]);
    expect([calls.started, await spent()]).toEqual([0, 0]);
  });

  it("un renglón dañado no borra los demás, y el gasto es del mes de Chile", async () => {
    const at = (iso: string) => createRenderBudget(root, 10, () => new Date(iso));
    const entry = { job: "a", org: ORG, plan: PLAN, usd: 1 };
    // 31 de diciembre a las 22:00 en Chile, aunque en UTC ya es enero.
    await at("2027-01-01T01:00:00Z").reserve(entry);
    // Terminó en enero: sigue siendo de diciembre.
    await at("2027-01-01T04:00:00Z").settle({ ...entry, usd: 0.5 });
    const { appendFileSync } = await import("node:fs");
    appendFileSync(join(root, "costs", "renders.jsonl"), "{roto\n");
    expect(await at("2027-01-01T02:00:00Z").spent()).toBe(0.5);
    expect(await at("2027-01-01T04:00:00Z").spent()).toBe(0);
  });
});

describe("cancelar", () => {
  it("lo detiene allá, cuenta lo que alcanzó a correr y no vuelve aunque la foto llegue", async () => {
    let release: (seen: Progress) => void = () => undefined;
    const { fake, calls } = engine({
      check: () => new Promise<Progress>((resolve) => (release = resolve)),
    });
    const mine = desk(fake);
    const { job } = await mine.order(place, asked());
    await until(() => calls.started === 1);
    await until(async () => {
      const file = join(root, "trabajos-render", ORG, PLAN, job.id, "estado.json");
      return readFileSync(file, "utf8").includes('"call"');
    });
    expect(await mine.cancel(place, job.id)).toMatchObject({ state: "cancelled" });
    release(done);
    await mine.settled();
    expect(await mine.list(place)).toMatchObject([{ state: "cancelled" }]);
    expect(await createPhotoStore(root).list(place)).toEqual([]);
    expect(calls.cancelled).toEqual(["fc-1"]);
    // Corrió menos de un segundo: no se lleva lo más caro del tope.
    expect(await spent()).toBeCloseTo(0.01, 1);
    expect(await spent()).toBeGreaterThan(0);
  });

  it("si no se sabe si se detuvo, cuenta lo más caro", async () => {
    const { fake } = engine({ cancel: async () => Promise.reject(new Error("x")) }, [
      { state: "rendering" },
    ]);
    const mine = desk(fake);
    const { job } = await mine.order(place, asked());
    await until(async () => (await mine.list(place))[0]?.state === "rendering");
    expect(await mine.cancel(place, job.id)).toMatchObject({ state: "cancelled" });
    await mine.settled();
    expect(await spent()).toBeCloseTo(0.4);
  });

  it("si se cancela mientras se prepara, no se manda", async () => {
    let release = (): void => undefined;
    const { fake, calls } = engine();
    const mine = desk(fake, {
      bundle: () => new Promise((resolve) => (release = () => resolve(new Uint8Array([1])))),
    });
    const { job } = await mine.order(place, asked());
    await mine.cancel(place, job.id);
    release();
    await mine.settled();
    expect([calls.started, await spent()]).toEqual([0, 0]);
  });

  it("uno que no existe, o con un nombre raro, no es nada", async () => {
    const mine = desk(engine().fake);
    for (const id of ["..", "../../x", "20261222T120000-00000000"]) {
      expect(await mine.cancel(place, id)).toBeNull();
    }
  });
});

describe("lo que se revisa antes de pagar", () => {
  it("si no cabe otra foto, no lo manda", async () => {
    const { fake, calls } = engine();
    const photos = createPhotoStore(root);
    const full = { ...photos, list: async () => Array(200).fill({}) as never };
    const refused = desk(fake, { photos: full }).order(place, asked());
    await expect(refused).rejects.toMatchObject({ code: "FULL" });
    expect([calls.started, await spent()]).toEqual([0, 0]);
  });

  it("si falta el 3D de un producto no se manda, y lo apartado se devuelve", async () => {
    const { fake, calls } = engine();
    const mine = desk(fake);
    const models = async (): Promise<never> => {
      // Primero se aparta la plata y después se baja lo pesado.
      expect(await spent()).toBeCloseTo(0.4);
      throw new RenderRefused("MODEL_MISSING", "falta");
    };
    await expect(mine.order(place, { ...asked(), models })).rejects.toMatchObject({
      code: "MODEL_MISSING",
    });
    expect([calls.started, await spent(), await mine.list(place)]).toEqual([0, 0, []]);
  });

  it("los pedidos solo los lee la cuenta de la app", async () => {
    const { fake } = engine({}, [{ state: "rendering" }]);
    const mine = desk(fake);
    const { job } = await mine.order(place, asked());
    const folder = join(root, "trabajos-render", ORG, PLAN, job.id);
    const modes = [folder, join(folder, "pedido.json"), join(folder, "estado.json")].map(
      (path) => statSync(path).mode & 0o077,
    );
    expect(modes).toEqual([0, 0, 0]);
    await mine.cancel(place, job.id);
    await mine.settled();
  });
});

describe("si algo se corta", () => {
  it("si se pierde la respuesta al mandar, insiste con el mismo nombre: no se paga dos veces", async () => {
    const { fake, calls } = engine();
    const { start } = fake;
    let lost = 2;
    const mine = desk({
      ...fake,
      start: async (bundle, ticket) => {
        const call = await start(bundle, ticket);
        if ((lost -= 1) >= 0) throw new TypeError("fetch failed");
        return call;
      },
    });
    const { job } = await mine.order(place, asked());
    await mine.settled();
    expect(await mine.list(place)).toMatchObject([{ state: "ready" }]);
    expect(calls.tickets).toEqual([job.id, job.id, job.id]);
  });

  it("si igual se rinde, el próximo igual sigue con ese nombre; uno que sí falló parte de nuevo", async () => {
    const { fake, calls } = engine({}, [{ state: "failed", reason: "x" }]);
    const { start } = fake;
    let lost = 3;
    const mine = desk({
      ...fake,
      start: async (bundle, ticket) => {
        const call = await start(bundle, ticket);
        if ((lost -= 1) >= 0) throw new TypeError("fetch failed");
        return call;
      },
    });
    const { job } = await mine.order(place, asked());
    await mine.settled();
    await mine.order(place, asked());
    await mine.settled();
    expect(calls.tickets).toEqual(Array(4).fill(job.id));
    const third = await mine.order(place, asked());
    await mine.settled();
    expect(calls.tickets.at(-1)).toBe(third.job.id);
  });

  it("despierta al otro día sin internet: espera, y no bota la foto que ya estaba lista", async () => {
    let time = Date.parse("2026-12-23T03:00:00Z");
    const { fake } = engine({
      check: async () => {
        time += 9 * 60 * 60_000;
        if (time < Date.parse("2026-12-23T22:00:00Z")) throw new TypeError("fetch failed");
        return done;
      },
    });
    const mine = desk(fake, { now: () => new Date(time) });
    await mine.order(place, asked());
    await mine.settled();
    expect(await mine.list(place)).toMatchObject([{ state: "ready" }]);
  });

  it("la espera en la cola no cuenta como demora, y con el motor mudo no espera para siempre", async () => {
    let time = Date.now();
    const says: Progress[] = [{ state: "queued" }, { state: "queued" }, { state: "rendering" }];
    const { fake } = engine({
      check: async () => {
        time += 90;
        return says.shift() ?? done;
      },
    });
    const mine = desk(fake, { now: () => new Date(time), patience: 100, queue: 200 });
    await mine.order(place, asked());
    await mine.settled();
    expect(await mine.list(place)).toMatchObject([{ state: "ready" }]);

    const mute = engine({}, [new TypeError("fetch failed")]);
    const other = desk(mute.fake, { silence: 20 });
    await other.order(place, asked({ aspect: 1 }));
    await other.settled();
    expect((await other.list(place))[0]?.message).toMatch(/no contesta/);
  });

  it("sin internet por un rato, sigue preguntando", async () => {
    const { fake } = engine({}, [new TypeError("x"), new EngineError(503), done]);
    const mine = desk(fake);
    await mine.order(place, asked());
    await mine.settled();
    expect(await mine.list(place)).toMatchObject([{ state: "ready" }]);
  });

  it("si nunca termina, lo detiene", async () => {
    const { fake, calls } = engine({}, [{ state: "rendering" }]);
    const mine = desk(fake, { patience: 30 });
    await mine.order(place, asked());
    await mine.settled();
    expect(await mine.list(place)).toMatchObject([
      { state: "failed", message: expect.stringMatching(/Demoró/) as string },
    ]);
    expect(calls.cancelled).toEqual(["fc-1"]);
  });

  it("si en la cola no parte nunca, lo saca antes de una hora; tres seguidos alcanzan", async () => {
    let time = Date.now();
    const late = (minutes: number, says: Progress[]) =>
      engine({
        check: async () => {
          time += minutes * 60_000;
          return says.length > 1 ? (says.shift() as Progress) : (says[0] as Progress);
        },
      });
    const stuck = late(5, [{ state: "queued" }]);
    const from = time;
    const first = desk(stuck.fake, { now: () => new Date(time) });
    await first.order(place, asked());
    await first.settled();
    expect((await first.list(place))[0]?.message).toMatch(/Demoró/);
    expect(stuck.calls.cancelled).toEqual(["fc-1"]);
    expect(time - from).toBeLessThan(60 * 60_000);

    const third = late(20, [
      { state: "queued" },
      { state: "queued" },
      { state: "rendering" },
      done,
    ]);
    const other = desk(third.fake, { now: () => new Date(time) });
    await other.order(place, asked({ aspect: 1 }));
    await other.settled();
    expect((await other.list(place))[0]).toMatchObject({ state: "ready" });
  });

  it("si lo publicado en Modal es otro, no manda la foto, no cuesta y lo dice", async () => {
    const { fake } = engine({ start: () => Promise.reject(new EngineMismatch()) });
    const mine = desk(fake);
    await mine.order(place, asked());
    await mine.settled();
    expect(await mine.list(place)).toMatchObject([
      { state: "failed", message: expect.stringMatching(/No mandé la foto.*Avísele/) as string },
    ]);
    expect(await spent()).toBe(0);
  });

  it("la app se reinicia: el que ya iba sigue, y el que no alcanzó a salir se dice", async () => {
    const { mkdirSync, writeFileSync } = await import("node:fs");
    const left = (id: string, more: object): void => {
      const folder = join(root, "trabajos-render", ORG, PLAN, id);
      mkdirSync(folder, { recursive: true });
      const at = new Date().toISOString();
      const job = { id, at, engine: "modal", revision: REVISION, version: 3, key: id, most: 0.4 };
      const size = { width: 1920, height: 1280 };
      writeFileSync(join(folder, "estado.json"), JSON.stringify({ ...job, ...size, ...more }));
      const { order, plan } = asked();
      writeFileSync(join(folder, "pedido.json"), JSON.stringify({ order, plan }));
    };
    left("20261222T120000-00000001", { state: "rendering", call: "fc-9" });
    left("20261222T120000-00000002", { state: "preparing" });
    const mine = desk(engine().fake);
    await mine.list(place);
    await mine.settled();
    const [lost, kept] = await mine.list(place);
    expect(lost).toMatchObject({ state: "failed", message: expect.stringMatching(/reinició/) });
    expect(kept).toMatchObject({ state: "ready" });
    // En la pantalla Renders: el último, si no resultó.
    expect(await mine.open(ORG, [PLAN])).toEqual([{ planId: PLAN, job: lost }]);
  });

  it("con el computador ocupado en otro, espera su turno", async () => {
    let busy = 2;
    const { fake } = engine({
      start: async () => {
        if ((busy -= 1) >= 0) throw new EngineBusy();
        return "x";
      },
    });
    const mine = desk(fake);
    await mine.order(place, asked());
    await mine.settled();
    expect(await mine.list(place)).toMatchObject([{ state: "ready" }]);
  });
});
