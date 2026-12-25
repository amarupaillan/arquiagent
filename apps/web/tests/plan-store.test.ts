import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Member } from "../lib/auth/session";
import { isWorking, jobOf } from "../lib/plans/jobs";
import { viewOf } from "../lib/plans/state";
import {
  createPlan,
  type Db,
  decide,
  learnedNotes,
  loadPlan,
  PlanError,
  type PlanSnapshot,
  restoreVersion,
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
const plan = async (): Promise<PlanSnapshot> => (await loadPlan(as(ana), planId, ana.orgId))!;
const seenNow = async (): Promise<string> => {
  const now = await plan();
  return viewOf(now.current?.id ?? null, now.pendingId);
};
const settled = () =>
  vi.waitFor(() => expect(isWorking(jobOf(planId))).toBe(false), { interval: 1 });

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

describe("de qué pieza habla", () => {
  it("queda guardada con el mensaje, la IA la recibe, y al reintentar también", async () => {
    await say("un muro");
    let prompt = "";
    const works = fake.generateObject!;
    const about = ["w1", "de_otro_plano"];
    const seen = await seenNow();
    fake.generateObject = async () => {
      throw new Error("sin conexión");
    };
    await sendMessage(as(ana), ana, planId, { said: "bótalo", photo: null, seen, about });
    await settled();
    expect((await plan()).messages.at(-1)?.about).toEqual(["w1"]);
    fake.generateObject = async (request) => {
      prompt = JSON.stringify(request);
      return works(request);
    };
    await retryLast(as(beto), beto, planId);
    await settled();
    expect(prompt).toContain("tiene elegido: w1.");
    expect(prompt).not.toContain("de_otro_plano");
    expect((await plan()).messages.at(-1)?.about).toEqual(["w1"]);
  });
});

describe("responder una pregunta (AC-3)", () => {
  const QUESTION = { text: "¿Hacia qué lado?", options: ["Derecha", "Izquierda"] };
  /** La próxima lectura propone estas operaciones y, si se pide, pregunta algo. */
  const nextReply = (ops: unknown[], questions: unknown[] = []): void => {
    fake.generateObject = async () => {
      const reply = answer(...ops);
      return { ...reply, output: { ...reply.output, questions } };
    };
  };
  const lastReplyId = async (): Promise<string> => (await plan()).messages.at(-1)!.reply!.id;
  async function reply(said: string, who = ana): Promise<void> {
    const now = { photo: null, seen: await seenNow(), answers: await lastReplyId() };
    await sendMessage(as(who), who, planId, { said, ...now });
    await settled();
  }
  const statuses = (): unknown[] => base.tables.proposal.map((row) => row.status);

  beforeEach(async () => {
    nextReply([wall("w1", 1000)], [QUESTION]);
    await say("un muro");
  });

  it("no acepta nada: suma la respuesta a lo que ya se veía en azul", async () => {
    nextReply([wall("w2", 2000)]);
    await reply("¿Hacia qué lado? Derecha.");
    const now = await plan();
    expect(base.tables.revision).toHaveLength(1);
    expect(now.current?.seq).toBe(1);
    expect(now.base.walls).toEqual({});
    expect([wallIds(now), now.changed]).toEqual([
      ["w1", "w2"],
      ["w1", "w2"],
    ]);
    expect(statuses()).toEqual(["superseded", "pending"]);
    expect(now.messages.map((message) => message.reply?.outcome)).toEqual(["pending", "pending"]);
  });

  it("la IA lee el plano con la propuesta puesta", async () => {
    let prompt = "";
    nextReply([]);
    const canned = fake.generateObject!;
    fake.generateObject = (request) => {
      prompt = request.prompt;
      return canned(request);
    };
    await reply("¿Hacia qué lado? Derecha.");
    expect(prompt).toContain('"id":"w1"');
  });

  it("mientras la IA lee la respuesta, la propuesta sigue en pantalla", async () => {
    const before = await plan();
    const answers = await lastReplyId();
    const release = holdAi();
    await sendMessage(as(ana), ana, planId, {
      said: "Derecha",
      photo: null,
      seen: await seenNow(),
      answers,
    });
    const during = await plan();
    expect([during.pendingId, wallIds(during)]).toEqual([before.pendingId, ["w1"]]);
    await release();
  });

  it("una respuesta que no cambia nada más conserva la propuesta", async () => {
    nextReply([]);
    await reply("¿Hacia qué lado? Derecha.");
    const now = await plan();
    expect([now.current?.seq, wallIds(now), now.pendingId]).toEqual([
      1,
      ["w1"],
      expect.any(String),
    ]);
    expect(statuses()).toEqual(["superseded", "pending"]);
  });

  it("una respuesta que saca lo propuesto deja el plano como estaba", async () => {
    nextReply([{ op: "wall.delete", id: "w1" }], [QUESTION]);
    await reply("¿Hacia qué lado? Ninguno.");
    const now = await plan();
    expect([now.pendingId, wallIds(now), now.current?.seq]).toEqual([null, [], 1]);
  });

  it("Deshacer descarta todo; Está bien lo guarda todo en una sola versión", async () => {
    nextReply([wall("w2", 2000)]);
    await reply("Derecha");
    const seen = await seenNow();
    const tables = structuredClone(base.tables);
    await decide(as(ana), ana, planId, "deshacer", seen);
    const undone = await plan();
    expect([wallIds(undone), undone.pendingId]).toEqual([[], null]);
    expect(undone.messages.map((message) => message.reply?.outcome)).toEqual(["undone", "undone"]);

    Object.assign(base.tables, tables);
    await decide(as(ana), ana, planId, "aceptar", seen);
    const accepted = await plan();
    expect([accepted.current?.seq, wallIds(accepted), accepted.pendingId]).toEqual([
      2,
      ["w1", "w2"],
      null,
    ]);
    expect(accepted.messages.map((message) => message.reply?.outcome)).toEqual([
      "accepted",
      "accepted",
    ]);
  });

  it("lo guardado se puede aplicar entero sobre la versión vigente", async () => {
    nextReply([{ op: "wall.move", id: "w1", delta: { x: 0, y: 500 } }], [QUESTION]);
    await reply("Derecha");
    nextReply([wall("w3", 3000)]);
    await reply("Izquierda");
    const last = base.tables.proposal.at(-1)!;
    expect((last.ops as Array<{ op: string }>).map((op) => op.op)).toEqual([
      "wall.add",
      "wall.move",
      "wall.add",
    ]);
    expect((await plan()).doc.walls.w1?.a.y).toBe(1500);
    expect(base.tables.revision).toHaveLength(1);
  });

  it("si la IA falla, la propuesta sigue ahí y se puede reintentar sin aceptarla", async () => {
    fake.generateObject = async () => {
      throw new Error("sin conexión");
    };
    await reply("Derecha");
    expect([wallIds(await plan()), base.tables.revision.length]).toEqual([["w1"], 1]);
    nextReply([wall("w2", 2000)]);
    await retryLast(as(ana), ana, planId);
    await settled();
    const now = await plan();
    expect([now.current?.seq, wallIds(now)]).toEqual([1, ["w1", "w2"]]);
    expect(statuses()).toEqual(["superseded", "pending"]);
  });

  it("también sirve si solo preguntaba, y si responde otra persona", async () => {
    await decide(as(ana), ana, planId, "aceptar", await seenNow());
    nextReply([], [QUESTION]);
    await say("corre el muro");
    nextReply([wall("w2", 2000)]);
    await reply("Derecha", beto);
    const now = await plan();
    expect([now.current?.seq, wallIds(now), Object.keys(now.base.walls)]).toEqual([
      2,
      ["w1", "w2"],
      ["w1"],
    ]);
  });

  it("no vale responder una pregunta que ya no es la última", async () => {
    const old = await lastReplyId();
    nextReply([wall("w2", 2000)]);
    await say("otro muro");
    const before = structuredClone(base.tables);
    const late = { said: "Derecha", photo: null, seen: await seenNow(), answers: old };
    expect(await codeOf(sendMessage(as(ana), ana, planId, late))).toBe("STALE");
    expect(base.tables).toEqual(before);
  });

  it("una corrección nueva sí da por bueno lo que estaba en pantalla (D53)", async () => {
    nextReply([wall("w2", 2000)]);
    await say("otro muro");
    const now = await plan();
    expect([now.current?.seq, Object.keys(now.base.walls), wallIds(now)]).toEqual([
      2,
      ["w1"],
      ["w1", "w2"],
    ]);
  });

  it("si no se pudo marcar la anterior, igual vale solo la última", async () => {
    base.updatesFail = true;
    nextReply([wall("w2", 2000)]);
    await reply("Derecha");
    base.updatesFail = false;
    expect(wallIds(await plan())).toEqual(["w1", "w2"]);
    await decide(as(ana), ana, planId, "deshacer", await seenNow());
    const now = await plan();
    expect([now.pendingId, wallIds(now)]).toEqual([null, []]);
    expect(now.messages.map((message) => message.reply?.outcome)).toEqual(["undone", "undone"]);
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
    await say("la sala");
    await decide(as(ana), ana, planId, "aceptar", await seenNow());
    await say("un muro");
    await sayAndFail("otro muro");
    await decide(as(ana), ana, planId, "deshacer", await seenNow());
    await retryLast(as(ana), ana, planId);
    await settled();
    const now = await plan();
    expect(wallIds(now)).toEqual(["w1", "w3"]);
    // El mensaje sin respuesta no aparece dos veces en la conversación.
    expect(now.messages.map((message) => [message.said, message.reply?.outcome])).toEqual([
      ["la sala", "accepted"],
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
    () => versionToExport(as(who), who, planId, seen, "con"),
  ];

  it("no hacen nada si la pantalla quedó atrás", async () => {
    await say("un muro");
    const old = await seenNow();
    await say("otro muro");
    const before = structuredClone(base.tables);
    for (const action of actions(beto, old)) expect(await codeOf(action())).toBe("STALE");
    expect(base.tables).toEqual(before);
  });

  it("exportar con el cambio lo acepta, y se puede repetir", async () => {
    await say("un muro");
    const seen = await seenNow();
    const version = await versionToExport(as(ana), ana, planId, seen, "con");
    expect(await versionToExport(as(ana), ana, planId, seen, "con")).toBe(version);
    const now = await plan();
    expect([now.current?.id, now.pendingId, wallIds(now)]).toEqual([version, null, ["w1"]]);
  });

  it("con un cambio sin responder no exporta hasta saber si va (D53)", async () => {
    await say("la sala");
    await say("un muro");
    const before = structuredClone(base.tables);
    expect(await codeOf(versionToExport(as(ana), ana, planId, await seenNow(), null))).toBe(
      "PENDING",
    );
    expect(base.tables).toEqual(before);
  });

  it("exportar sin el cambio usa el plano aceptado y la propuesta sigue esperando (D53)", async () => {
    await say("la sala");
    await say("un muro");
    const old = await plan();
    const before = structuredClone(base.tables);
    const version = await versionToExport(as(ana), ana, planId, await seenNow(), "sin");
    expect(version).toBe(old.current?.id);
    expect(base.tables).toEqual(before);
    expect((await plan()).pendingId).toBe(old.pendingId);
  });

  it("sin el cambio y sin plano aceptado no exporta ni acepta la propuesta", async () => {
    await say("un muro");
    const before = structuredClone(base.tables);
    expect(await codeOf(versionToExport(as(ana), ana, planId, await seenNow(), "sin"))).toBe(
      "EMPTY",
    );
    expect(base.tables).toEqual(before);
  });

  it("sin nada pendiente exporta sin preguntar", async () => {
    await say("un muro");
    await decide(as(ana), ana, planId, "aceptar", await seenNow());
    const version = await versionToExport(as(ana), ana, planId, await seenNow(), null);
    expect(version).toBe((await plan()).current?.id);
  });

  it("los dos botones de exportar a la vez dan la misma versión", async () => {
    await say("un muro");
    const seen = await seenNow();
    const both = await Promise.all(
      [1, 2].map(() => versionToExport(as(ana), ana, planId, seen, "con")),
    );
    expect(both[0]).toBe(both[1]);
  });

  it("se puede deshacer lo que se exportó sin refrescar la pantalla", async () => {
    await say("la sala");
    await say("un muro");
    const seen = await seenNow();
    await versionToExport(as(ana), ana, planId, seen, "con");
    await decide(as(ana), ana, planId, "deshacer", seen);
    const now = await plan();
    expect([wallIds(now), now.messages.at(-1)?.reply?.outcome]).toEqual([["w1"], "undone"]);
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

describe("otra organización", () => {
  it("un plano que se puede mirar en otra no se abre, no se cambia ni se aprende de él", async () => {
    await say("un muro");
    const seen = await seenNow();
    const other: Member = { ...ana, orgId: "99999999-9999-4999-8999-999999999999" };
    expect(await loadPlan(as(ana), planId, other.orgId)).toBeNull();
    expect(await codeOf(decide(as(ana), other, planId, "aceptar", seen))).toBe("NOT_FOUND");
    base.tables.learned_note.push(
      { id: "a", org_id: ana.orgId, text: "mío", created_at: "1" },
      { id: "b", org_id: other.orgId, text: "ajeno", created_at: "2" },
    );
    expect(await learnedNotes(as(ana), ana.orgId)).toEqual(["mío"]);
  });
});

describe("historia", () => {
  const story = async () =>
    (await plan()).messages.map((message) => [message.said, message.reply?.outcome]);

  it("aceptar A, aceptar B, deshacer, deshacer y seguir con C queda en orden", async () => {
    for (const said of ["A", "B", "C"]) {
      await say(said);
      await decide(as(ana), ana, planId, "aceptar", await seenNow());
    }
    for (let i = 0; i < 2; i += 1) {
      await decide(as(ana), ana, planId, "deshacer", await seenNow());
    }
    expect(await story()).toEqual([
      ["A", "accepted"],
      ["B", "undone"],
      ["C", "undone"],
    ]);
    await say("D");
    expect(await story()).toEqual([
      ["A", "accepted"],
      ["B", "undone"],
      ["C", "undone"],
      ["D", "pending"],
    ]);
    expect(wallIds(await plan())).toEqual(["w1", "w4"]);
  });

  it("Deshacer no llega a la hoja en blanco: el primer dibujo no se pierde de un toque", async () => {
    await say("A");
    expect((await plan()).canUndo).toBe(true);
    await decide(as(ana), ana, planId, "aceptar", await seenNow());
    expect((await plan()).canUndo).toBe(false);
    const again = decide(as(ana), ana, planId, "deshacer", await seenNow());
    expect(await codeOf(again)).toBe("NOTHING_TO_UNDO");
    expect(wallIds(await plan())).toEqual(["w1"]);
  });

  it("marca como deshecho un cambio aunque haya fallado la marca de aceptado", async () => {
    await say("A");
    await decide(as(ana), ana, planId, "aceptar", await seenNow());
    await say("B");
    base.updatesFail = true;
    await decide(as(ana), ana, planId, "aceptar", await seenNow());
    base.updatesFail = false;
    expect((await story()).at(-1)).toEqual(["B", "accepted"]);
    await decide(as(ana), ana, planId, "deshacer", await seenNow());
    expect((await story()).at(-1)).toEqual(["B", "undone"]);
  });

  it("la lista de versiones va de la más nueva a la más antigua y dice cuáles valen", async () => {
    await say("A");
    await say("B");
    await decide(as(ana), ana, planId, "aceptar", await seenNow());
    await decide(as(ana), ana, planId, "deshacer", await seenNow());
    const { versions, current } = await plan();
    expect(versions.map(({ seq, said, kind, standing }) => [seq, said, kind, standing])).toEqual([
      [4, "A", "undo", true],
      [3, "B", "change", false],
      [2, "A", "change", true],
      [1, "", "start", true],
    ]);
    expect(versions.filter((version) => version.current).map((version) => version.id)).toEqual([
      current?.id,
    ]);
    expect(versions[0]?.copyOf).toBe(versions[2]?.id);
    expect(versions.every((version) => typeof version.at === "string")).toBe(true);
  });

  it("una versión armada con respuestas lleva lo que se pidió al principio", async () => {
    await say("un muro");
    const answers = (await plan()).messages[0]!.reply!.id;
    const seen = await seenNow();
    await sendMessage(as(ana), ana, planId, { said: "¿Dónde? Ahí.", photo: null, seen, answers });
    await settled();
    await decide(as(ana), ana, planId, "aceptar", await seenNow());
    expect((await plan()).versions[0]).toMatchObject({ said: "un muro", kind: "change" });
  });
});

describe("un plano que después no se podría abrir", () => {
  it("no se guarda, y Deshacer lo saca de la pantalla", async () => {
    const far = { ...wall("w1", 0), a: { x: 600_000, y: 0 }, b: { x: 603_000, y: 0 } };
    fake.generateObject = async () => answer(far);
    await say("un muro");
    await decide(as(ana), ana, planId, "aceptar", await seenNow());
    fake.generateObject = async () =>
      answer({ op: "wall.move", id: "w1", delta: { x: 500_000, y: 0 } });
    await say("córrelo");
    const saved = base.tables.revision.length;
    expect(await codeOf(decide(as(ana), ana, planId, "aceptar", await seenNow()))).toBe("CANNOT");
    expect(base.tables.revision).toHaveLength(saved);
    await decide(as(ana), ana, planId, "deshacer", await seenNow());
    expect(wallIds(await plan())).toEqual(["w1"]);
  });
});

describe("volver a una versión", () => {
  const versionId = async (seq: number): Promise<string> =>
    (await plan()).versions.find((version) => version.seq === seq)!.id;
  const accept = async (said: string): Promise<void> => {
    await say(said);
    await decide(as(ana), ana, planId, "aceptar", await seenNow());
  };

  beforeEach(async () => {
    await accept("A");
    await accept("B");
    await accept("C");
  });

  it("crea una versión nueva igual a esa y no toca ninguna otra", async () => {
    const before = structuredClone(base.tables.revision);
    await restoreVersion(as(ana), ana, planId, await versionId(2), await seenNow());
    const now = await plan();
    expect([now.current?.seq, wallIds(now)]).toEqual([5, ["w1"]]);
    expect(base.tables.revision.slice(0, 4)).toEqual(before);
    expect(now.messages.map((message) => message.reply?.outcome)).toEqual([
      "accepted",
      "undone",
      "undone",
    ]);
  });

  it("Deshacer vuelve a lo que había antes de restaurar, y sigue hacia atrás", async () => {
    await restoreVersion(as(ana), ana, planId, await versionId(2), await seenNow());
    const seen: string[][] = [];
    for (let i = 0; i < 3; i += 1) {
      await decide(as(ana), ana, planId, "deshacer", await seenNow());
      seen.push(wallIds(await plan()));
    }
    expect(seen).toEqual([["w1", "w2", "w3"], ["w1", "w2"], ["w1"]]);
    expect((await plan()).canUndo).toBe(false);
  });

  it("restaurar la anterior y deshacer devuelve la que había", async () => {
    await restoreVersion(as(ana), ana, planId, await versionId(3), await seenNow());
    expect(wallIds(await plan())).toEqual(["w1", "w2"]);
    await decide(as(ana), ana, planId, "deshacer", await seenNow());
    expect(wallIds(await plan())).toEqual(["w1", "w2", "w3"]);
  });

  it("descarta la propuesta pendiente y la marca", async () => {
    await say("D");
    await restoreVersion(as(ana), ana, planId, await versionId(3), await seenNow());
    const now = await plan();
    expect([now.pendingId, wallIds(now)]).toEqual([null, ["w1", "w2"]]);
    expect(now.messages.at(-1)?.reply?.outcome).toBe("undone");
  });

  it("la descarta aunque falle la marca: la versión ya quedó guardada", async () => {
    await say("D");
    const target = await versionId(3);
    base.updatesFail = true;
    await restoreVersion(as(ana), ana, planId, target, await seenNow());
    base.updatesFail = false;
    const now = await plan();
    expect([now.pendingId, now.messages.at(-1)?.reply?.outcome]).toEqual([null, "undone"]);
  });

  it("volver a la vigente solo descarta la propuesta", async () => {
    await say("D");
    await restoreVersion(as(ana), ana, planId, await versionId(4), await seenNow());
    expect([(await plan()).current?.seq, (await plan()).pendingId]).toEqual([4, null]);
    const again = restoreVersion(as(ana), ana, planId, await versionId(4), await seenNow());
    expect(await codeOf(again)).toBe("SAME_VERSION");
  });

  it("no hace nada con una pantalla atrasada ni con una versión de otro plano", async () => {
    const old = await seenNow();
    const first = await versionId(1);
    await say("D");
    const before = structuredClone(base.tables);
    expect(await codeOf(restoreVersion(as(ana), ana, planId, first, old))).toBe("STALE");
    const foreign = "00000000-0000-4000-8000-000000000009";
    expect(await codeOf(restoreVersion(as(ana), ana, planId, foreign, await seenNow()))).toBe(
      "NOT_FOUND",
    );
    expect(base.tables).toEqual(before);
  });
});

/** Cualquier mezcla de acciones se compara con un modelo simple: una pila de lo que vale. */
describe("mezclas al azar", () => {
  it.each([1, 2, 3, 4, 5, 6])("semilla %i", async (seed) => {
    let state = seed * 7919;
    const random = (): number => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
    let turn = 0;
    /** Muros de cada versión a la que Deshacer puede volver; la última es la vigente. */
    const trail: string[][] = [];
    let pending: string[] | null = null;
    const order: string[] = [];
    const accept = (): void => {
      if (pending) trail.push(pending);
      pending = null;
    };
    for (let step = 0; step < 14; step += 1) {
      const dice = random();
      const now = await plan();
      if (dice < 0.5 || trail.length === 0) {
        const answering = dice < 0.2 && now.proposals.length > 0;
        const said = `m${(turn += 1)}`;
        const answers = answering ? now.proposals.at(-1)!.id : null;
        await sendMessage(as(ana), ana, planId, {
          said,
          photo: null,
          seen: await seenNow(),
          answers,
        });
        await settled();
        if (trail.length === 0) trail.push([]);
        if (!answering) accept();
        pending = [...(pending ?? trail.at(-1)!), `w${walls}`];
        order.push(said);
      } else if (dice < 0.65) {
        await decide(as(ana), ana, planId, "aceptar", await seenNow());
        accept();
      } else if (dice < 0.9) {
        if (!now.canUndo) continue;
        await decide(as(ana), ana, planId, "deshacer", await seenNow());
        if (pending) pending = null;
        else trail.pop();
      } else {
        // La inmediatamente anterior equivale a deshacer: se prueba aparte.
        const target = now.versions.find((version) => !version.standing);
        if (!target) continue;
        const doc = base.tables.revision.find((row) => row.id === target.id)!.doc;
        await restoreVersion(as(ana), ana, planId, target.id, await seenNow());
        pending = null;
        trail.push(Object.keys((doc as { walls: object }).walls));
      }
      const after = await plan();
      expect(wallIds(after)).toEqual(pending ?? trail.at(-1));
      expect(after.canUndo).toBe(pending !== null || (trail.at(-2)?.length ?? 0) > 0);
      expect(after.messages.map((message) => message.said)).toEqual(order);
      // Cada mensaje agrega un muro: está vivo si y solo si su muro se ve.
      after.messages.forEach((message, index) => {
        const alive = wallIds(after).includes(`w${index + 1}`);
        expect([message.said, message.reply?.outcome !== "undone"]).toEqual([message.said, alive]);
      });
    }
  });
});

describe("un plano que la app no entiende", () => {
  it("no se abre, no se cambia y no se exporta", async () => {
    await say("un muro");
    const seen = await seenNow();
    const { versions } = await plan();
    base.tables.revision[0]!.doc = { version: 99, walls: {} };
    const before = structuredClone(base.tables);
    const tries = [
      loadPlan(as(ana), planId, ana.orgId),
      sendMessage(as(ana), ana, planId, { said: "otro", photo: null, seen }),
      decide(as(ana), ana, planId, "aceptar", seen),
      decide(as(ana), ana, planId, "deshacer", seen),
      versionToExport(as(ana), ana, planId, seen, "con"),
      restoreVersion(as(ana), ana, planId, versions[0]!.id, seen),
      retryLast(as(ana), ana, planId),
    ];
    for (const attempt of tries) expect(await codeOf(attempt)).toBe("PLAN_NEWER");
    expect(base.tables).toEqual(before);
  });

  it("tampoco se vuelve a una versión que no se entiende", async () => {
    await say("A");
    await say("B");
    base.tables.revision[0]!.doc = { version: 99 };
    await decide(as(ana), ana, planId, "aceptar", await seenNow());
    const first = (await plan()).versions.at(-1)!.id;
    const count = base.tables.revision.length;
    expect(await codeOf(restoreVersion(as(ana), ana, planId, first, await seenNow()))).toBe(
      "PLAN_NEWER",
    );
    expect(base.tables.revision).toHaveLength(count);
  });
});
