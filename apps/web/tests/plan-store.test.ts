import { docsEqual, emptyDoc } from "@arquiagent/plan-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Member } from "../lib/auth/session";
import { isWorking, jobOf } from "../lib/plans/jobs";
import { viewOf } from "../lib/plans/state";
import {
  createPlan,
  type Db,
  decide,
  loadPlan,
  PlanError,
  type PlanSnapshot,
  retryLast,
  sendMessage,
  versionToExport,
} from "../lib/plans/store";
import type { SketchAi } from "../lib/sketch/read";
import { FakeDb } from "./fake-db";

// La base, la IA y la foto son de mentira; las reglas de lib/plans, las de verdad.
const fake = vi.hoisted(() => ({
  db: null as unknown,
  /** null: no hay IA conectada. */
  generateObject: null as SketchAi["generateObject"] | null,
}));
vi.mock("server-only", () => ({}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: (_url: string, _key: string, options: { global: { headers: Headers } }) =>
    (fake.db as FakeDb).as(
      (options.global.headers as unknown as { Authorization: string }).Authorization.slice(7),
    ),
}));
vi.mock("../lib/plans/ai", () => ({
  sketchAi: () =>
    fake.generateObject && {
      ai: { generateObject: fake.generateObject },
      model: "modelo",
      effort: "low",
    },
}));

const person = (userId: string): Member => ({
  userId,
  orgId: "org",
  role: "architect",
  email: undefined,
  displayName: null,
});
const ana = person("ana");
const beto = person("beto");

const wall = (id: string, y: number) => ({
  op: "wall.add",
  id,
  a: { x: 0, y },
  b: { x: 3000, y },
  thickness: 150,
  kind: "existing",
});
const answer = (...ops: unknown[]) => ({
  output: {
    understood: "Puse un muro.",
    ops,
    measurements: [],
    assumptions: [],
    questions: [],
    lessons: [],
  },
  model: "modelo",
});

let base: FakeDb;
let planId: string;
/** Muros que la IA va agregando, uno por lectura. */
let walls: number;

beforeEach(async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "publica");
  base = new FakeDb();
  fake.db = base;
  walls = 0;
  fake.generateObject = async () => {
    walls += 1;
    return answer(wall(`w${walls}`, walls * 1000));
  };
  planId = await createPlan(as(ana), ana, "Cocina");
});

const as = (who: Member): Db => base.as(who.userId) as unknown as Db;
const plan = async (): Promise<PlanSnapshot> => (await loadPlan(as(ana), planId))!;
const seenNow = async (): Promise<string> => {
  const now = await plan();
  return viewOf(now.current?.id ?? null, now.pendingId);
};
const settled = () => vi.waitFor(() => expect(isWorking(jobOf(planId))).toBe(false));

async function say(said: string, who = ana, seen?: string): Promise<void> {
  const now = seen ?? (await seenNow());
  await sendMessage(as(who), who, planId, { said, photo: null, seen: now });
  await settled();
}
/** Un mensaje que la IA no alcanza a responder. */
async function sayAndFail(said: string): Promise<void> {
  const works = fake.generateObject;
  fake.generateObject = async () => {
    throw new Error("sin conexión");
  };
  await say(said);
  fake.generateObject = works;
}
/** La IA se queda pensando hasta que la prueba la suelta. */
function holdAi(): () => Promise<void> {
  const works = fake.generateObject!;
  let finish = (): void => {};
  const held = new Promise<void>((resolve) => {
    finish = resolve;
  });
  fake.generateObject = async (request) => {
    await held;
    return works(request);
  };
  return async () => {
    finish();
    await settled();
  };
}
const codeOf = (attempt: Promise<unknown>): Promise<string> =>
  attempt.then(
    () => "ok",
    (error: unknown) => (error instanceof PlanError ? error.code : "otro error"),
  );
const wallIds = (snapshot: PlanSnapshot): string[] => Object.keys(snapshot.doc.walls);

describe("mandar un mensaje", () => {
  it("deja la respuesta como propuesta y seguir hablando la da por buena", async () => {
    await say("un muro");
    const first = await plan();
    expect([first.current?.seq, wallIds(first), first.pendingId]).toEqual([
      1,
      ["w1"],
      expect.any(String),
    ]);
    await say("otro muro");
    const second = await plan();
    expect([second.current?.seq, wallIds(second)]).toEqual([2, ["w1", "w2"]]);
  });

  it("si faltaba la IA, no guarda nada a medias y después sirve el mismo plano", async () => {
    const works = fake.generateObject;
    fake.generateObject = null;
    const first = { said: "un muro", photo: null, seen: null };
    expect(await codeOf(sendMessage(as(ana), ana, planId, first))).toBe("AI_NOT_CONFIGURED");
    expect((await plan()).messages).toEqual([]);
    fake.generateObject = works;
    await sendMessage(as(ana), ana, planId, first);
    await settled();
    expect(wallIds(await plan())).toEqual(["w1"]);
  });

  it("si no pudo guardar la foto, se puede mandar de nuevo", async () => {
    base.uploadsFail = true;
    const photo = new Uint8Array([1]);
    const first = { said: "", photo, seen: null };
    expect(await codeOf(sendMessage(as(ana), ana, planId, first))).toBe("PHOTO_FAILED");
    expect((await plan()).messages).toEqual([]);
    base.uploadsFail = false;
    expect(await codeOf(sendMessage(as(ana), ana, planId, first))).toBe("ok");
    await settled();
    expect(base.uploads).toHaveLength(1);
  });

  it("dos a la vez: se guarda uno solo y el otro espera", async () => {
    const seen = await seenNow();
    const release = holdAi();
    const both = await Promise.all(
      [ana, beto].map((who) =>
        codeOf(sendMessage(as(who), who, planId, { said: "un muro", photo: null, seen })),
      ),
    );
    await release();
    expect(both).toEqual(["ok", "BUSY"]);
    expect((await plan()).messages).toHaveLength(1);
  });

  it("no da por buena una propuesta que la persona no alcanzó a ver", async () => {
    const before = await seenNow();
    await say("un muro");
    expect(await codeOf(say("corre la puerta", beto, before))).toBe("STALE");
    const now = await plan();
    expect([now.current?.seq, now.messages.length]).toEqual([1, 1]);
  });

  it("sin decir qué tenía en pantalla solo sirve para empezar un plano", async () => {
    await say("un muro");
    const blind = { said: "otro", photo: null, seen: null };
    expect(await codeOf(sendMessage(as(ana), ana, planId, blind))).toBe("STALE");
  });
});

describe("volver a intentar", () => {
  it("responde el mismo mensaje, sin copiarlo", async () => {
    await sayAndFail("un muro");
    await retryLast(as(ana), ana, planId);
    await settled();
    expect(base.tables.intent).toHaveLength(1);
    expect((await plan()).messages.at(-1)?.reply?.outcome).toBe("pending");
  });

  it("después de deshacer, la respuesta calza con el plano de ahora", async () => {
    await say("un muro");
    await sayAndFail("otro muro");
    await decide(as(ana), ana, planId, "deshacer", await seenNow());
    await retryLast(as(ana), ana, planId);
    await settled();
    const now = await plan();
    expect(wallIds(now)).toEqual(["w2"]);
    // El mensaje sin respuesta no aparece dos veces en la conversación.
    expect(now.messages.map((message) => [message.said, message.reply?.outcome])).toEqual([
      ["un muro", "undone"],
      ["otro muro", "pending"],
    ]);
  });

  it("otra persona puede reintentar y la respuesta se guarda", async () => {
    await sayAndFail("un muro");
    await retryLast(as(beto), beto, planId);
    await settled();
    const now = await plan();
    expect([wallIds(now), now.messages.length]).toEqual([["w1"], 1]);
  });

  it("no repite un mensaje que ya tiene respuesta", async () => {
    await say("un muro");
    expect(await codeOf(retryLast(as(ana), ana, planId))).toBe("NOTHING_TO_RETRY");
  });
});

describe("aceptar, deshacer y exportar", () => {
  const actions = (who: Member, seen: string) => [
    () => decide(as(who), who, planId, "aceptar", seen),
    () => decide(as(who), who, planId, "deshacer", seen),
    () => versionToExport(as(who), who, planId, seen),
  ];

  it("no hacen nada si la pantalla quedó atrás", async () => {
    await say("un muro");
    const old = await seenNow();
    await say("otro muro");
    const before = structuredClone(base.tables);
    for (const action of actions(beto, old)) expect(await codeOf(action())).toBe("STALE");
    expect(base.tables).toEqual(before);
  });

  it("exportar guarda la propuesta que está en pantalla y se puede repetir", async () => {
    await say("un muro");
    const seen = await seenNow();
    const version = await versionToExport(as(ana), ana, planId, seen);
    expect(await versionToExport(as(ana), ana, planId, seen)).toBe(version);
    const now = await plan();
    expect([now.current?.id, now.pendingId, wallIds(now)]).toEqual([version, null, ["w1"]]);
  });

  it("los dos botones de exportar a la vez dan la misma versión", async () => {
    await say("un muro");
    const seen = await seenNow();
    const both = await Promise.all([1, 2].map(() => versionToExport(as(ana), ana, planId, seen)));
    expect(both[0]).toBe(both[1]);
  });

  it("se puede deshacer lo que se exportó sin refrescar la pantalla", async () => {
    await say("un muro");
    const seen = await seenNow();
    await versionToExport(as(ana), ana, planId, seen);
    await decide(as(ana), ana, planId, "deshacer", seen);
    const now = await plan();
    expect([docsEqual(now.doc, emptyDoc()), now.messages[0]?.reply?.outcome]).toEqual([
      true,
      "undone",
    ]);
  });

  it("esperan mientras la IA lee", async () => {
    const seen = await seenNow();
    const release = holdAi();
    await sendMessage(as(ana), ana, planId, { said: "un muro", photo: null, seen });
    for (const action of actions(ana, seen)) expect(await codeOf(action())).toBe("BUSY");
    await release();
    expect((await plan()).pendingId).not.toBeNull();
  });
});
