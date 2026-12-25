import type { Command } from "@arquiagent/plan-contract";
import { resolveCommand } from "@arquiagent/plan-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Member } from "../lib/auth/session";
import { type NewCommand, proposeCommand } from "../lib/plans/commands";
import { startJob } from "../lib/plans/jobs";
import { PLAN_VIEW, type Resolver } from "../lib/plans/run-command";
import { viewOf } from "../lib/plans/state";
import {
  createPlan,
  type Db,
  decide,
  loadPlan,
  PlanError,
  type PlanSnapshot,
} from "../lib/plans/store";
import { FakeDb } from "./fake-db";
import { kitchen, stubResolve } from "./stub-resolve";

vi.mock("server-only", () => ({}));
const fake = vi.hoisted(() => ({ products: [] as object[] }));
vi.mock("../lib/library/store", () => ({ listProducts: async () => fake.products }));
const keptInLibrary = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("../lib/library/own", async (real) => ({
  ...(await real<typeof import("../lib/library/own")>()),
  keepComponents: keptInLibrary,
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

let base: FakeDb;
let planId: string;
const as = (who: Member): Db => base.as(who.userId) as unknown as Db;

beforeEach(async () => {
  base = new FakeDb();
  planId = await createPlan(as(ana), ana, "Cocina");
  base.insert("revision", "ana", {
    project_id: planId,
    kind: "plan",
    seq: 1,
    parent_id: null,
    based_on: {},
    doc: kitchen(),
  });
});

const plan = async (): Promise<PlanSnapshot> => (await loadPlan(as(ana), planId, ana.orgId))!;
const seenNow = async (): Promise<string> => {
  const now = await plan();
  return viewOf(now.current?.id ?? null, now.pendingId);
};
const move = (mm: number, id = "e1", direction: "left" | "right" = "right"): Command => ({
  verb: "move_by",
  id,
  direction,
  mm,
});
async function propose(
  command: Command,
  over: Partial<NewCommand> = {},
  who = ana,
  resolve: Resolver = stubResolve,
) {
  return proposeCommand(
    as(who),
    who,
    planId,
    {
      commands: [command],
      view: PLAN_VIEW,
      said: "Mover el mesón",
      seen: await seenNow(),
      selected: ["e1"],
      source: "button",
      ...over,
    },
    resolve,
  );
}
const codeOf = (attempt: Promise<unknown>): Promise<string> =>
  attempt.then(
    () => "ok",
    (error: unknown) => (error instanceof PlanError ? error.code : String(error)),
  );
const xOf = (snapshot: PlanSnapshot, id = "e1") => snapshot.doc.equipment[id]?.position.x;

describe("proponer un cambio con los botones", () => {
  it("queda pendiente, con su frase, y sin tocar el plano guardado", async () => {
    const result = await propose(move(100));
    const now = await plan();
    expect(result).toEqual({
      kind: "proposed",
      said: "Corrí mesón 10 cm (right).",
      seen: viewOf(now.current!.id, now.pendingId),
    });
    expect([now.current?.seq, xOf(now), now.base.equipment.e1?.position.x]).toEqual([
      1, 1400, 1300,
    ]);
    expect(now.changed).toEqual(["e1"]);
    expect(now.messages.at(-1)).toMatchObject({
      said: "Mover el mesón",
      reply: { understood: "Corrí mesón 10 cm (right).", outcome: "pending" },
    });
    expect(base.tables.intent[0]?.selected_entity_ids).toEqual(["e1"]);
  });

  it("los toques seguidos sobre la misma pieza son un solo cambio", async () => {
    await propose(move(10));
    await propose(move(10));
    await propose(move(10));
    const now = await plan();
    expect([now.current?.seq, now.revisions.length, xOf(now)]).toEqual([1, 1, 1330]);
    expect(now.messages).toHaveLength(1);
    expect(now.messages[0]?.reply?.understood).toBe("Corrí mesón 3 cm (right).");
    expect(base.tables.proposal.map((row) => row.status)).toEqual([
      "superseded",
      "superseded",
      "pending",
    ]);
  });

  it("deshacer bota todos esos toques de una vez", async () => {
    await propose(move(10));
    await propose(move(10));
    await decide(as(ana), ana, planId, "deshacer", await seenNow());
    const now = await plan();
    expect([xOf(now), now.pendingId, now.revisions.length]).toEqual([1300, null, 1]);
  });

  it("los gestos del diseñador se deshacen de a uno", async () => {
    await propose(move(10), { source: "hand" });
    await propose(move(10), { source: "hand" });
    await propose(move(10), { source: "hand" });
    await decide(as(ana), ana, planId, "deshacer", await seenNow());
    expect(xOf(await plan())).toBe(1320);
    await decide(as(ana), ana, planId, "deshacer", await seenNow());
    expect(xOf(await plan())).toBe(1310);
  });

  it("en la librería queda la forma con que se queda la persona, no cada arrastre", async () => {
    keptInLibrary.mockClear();
    await propose(move(10), { source: "hand" });
    await propose(move(10), { source: "hand" });
    await propose(move(10), { source: "hand" });
    expect(keptInLibrary).not.toHaveBeenCalled();
    await decide(as(ana), ana, planId, "aceptar", await seenNow());
    expect(keptInLibrary).toHaveBeenCalledTimes(1);
  });

  it("si deshace un arrastre, la forma con que se queda va a la librería", async () => {
    await propose(move(10), { source: "hand" });
    await propose(move(10), { source: "hand" });
    keptInLibrary.mockClear();
    await decide(as(ana), ana, planId, "deshacer", await seenNow());
    expect(keptInLibrary).toHaveBeenCalledTimes(1);
    const [[, , made]] = keptInLibrary.mock.calls as unknown as [
      [unknown, unknown, { after: { equipment: Record<string, { position: { x: number } }> } }],
    ];
    expect(made.after.equipment.e1?.position.x).toBe(1310);
  });

  it("un toque de botón no se junta con un gesto anterior", async () => {
    await propose(move(10), { source: "hand" });
    await propose(move(10));
    await decide(as(ana), ana, planId, "deshacer", await seenNow());
    expect(xOf(await plan())).toBe(1310);
  });

  it("ir y volver deja el plano como estaba, sin nada pendiente", async () => {
    await propose(move(50));
    const back = await propose(move(50, "e1", "left"));
    const now = await plan();
    expect([now.pendingId, xOf(now)]).toEqual([null, 1300]);
    expect(back).toMatchObject({ kind: "proposed", seen: viewOf(now.current!.id, null) });
  });

  it("otra pieza es otra corrección: da por buena la anterior (D53)", async () => {
    await propose(move(100));
    await propose(move(50, "e2"));
    const now = await plan();
    expect([now.current?.seq, now.base.equipment.e1?.position.x, xOf(now, "e2")]).toEqual([
      2, 1400, 4050,
    ]);
    expect(now.changed).toEqual(["e2"]);
    expect(now.versions[0]).toMatchObject({
      said: "Mover el mesón",
      did: "Corrí mesón 10 cm (right).",
    });
  });

  it("una frase sobre la misma pieza no se suma a los toques", async () => {
    await propose(move(100));
    await propose(move(100), { source: "phrase" });
    const now = await plan();
    expect([now.current?.seq, xOf(now)]).toEqual([2, 1500]);
  });

  it("si otra persona sigue el ajuste, la respuesta queda a su nombre", async () => {
    await propose(move(10));
    await propose(move(10), {}, beto);
    const now = await plan();
    expect([now.current?.seq, xOf(now)]).toEqual([1, 1320]);
    expect(base.tables.intent.map((row) => row.created_by)).toEqual(["ana", "beto"]);
  });
});

describe("lo que no se puede proponer", () => {
  it("una pregunta vuelve con opciones y no guarda ni acepta nada", async () => {
    await propose(move(100));
    const before = structuredClone(base.tables);
    const result = await propose({
      verb: "snap_to",
      id: "e2",
      target: { kind: "corner" },
      angle: 45,
    });
    expect(result).toMatchObject({ kind: "question", options: [{ label: "Girada" }, {}] });
    expect(base.tables).toEqual(before);
  });

  it("un error tampoco cambia nada", async () => {
    await propose(move(100));
    const before = structuredClone(base.tables);
    expect(await codeOf(propose(move(10, "no-existe")))).toBe("CANNOT");
    expect(base.tables).toEqual(before);
  });

  it("no toca lo que la persona no estaba viendo", async () => {
    const old = await seenNow();
    await propose(move(100));
    expect(await codeOf(propose(move(100), { seen: old }))).toBe("STALE");
  });

  it("espera a que termine la lectura en curso", async () => {
    let finish = (): void => {};
    startJob(planId, () => new Promise((done) => (finish = done)));
    expect(await codeOf(propose(move(100)))).toBe("BUSY");
    finish();
  });

  it("calcula todo en el servidor: dos toques a la vez no pisan nada", async () => {
    const seen = await seenNow();
    const both = await Promise.all([
      codeOf(propose(move(10), { seen })),
      codeOf(propose(move(10), { seen })),
    ]);
    expect(both.sort()).toEqual(["STALE", "ok"]);
    expect(xOf(await plan())).toBe(1310);
  });
});

describe("terminaciones de un equipo de marca", () => {
  const PRODUCT = "11111111-1111-4111-8111-111111111111";
  const copper = (target: string): Command => ({
    verb: "raw",
    ops: [{ op: "finish.set", target, finish: { material: "cobre" } }],
  });
  const branded = (brand: string | null): void => {
    const doc = kitchen();
    doc.equipment.e1 = { ...doc.equipment.e1!, catalog_id: PRODUCT };
    base.insert("revision", "ana", {
      project_id: planId,
      kind: "plan",
      seq: 2,
      parent_id: null,
      based_on: {},
      doc,
    });
    fake.products = [
      {
        id: PRODUCT,
        tag: brand === null ? "file" : "certified",
        brand,
        generic: false,
        model3d: { url: "/x", ready: true },
      },
    ];
  };

  it("el servidor no deja, aunque la pantalla no lo haya visto", async () => {
    branded("Rational");
    await expect(propose(copper("e1/body"), {}, ana, resolveCommand)).rejects.toMatchObject({
      status: 422,
      message: expect.stringContaining("es un producto de marca y no se modifica"),
    });
    expect((await plan()).pendingId).toBeNull();
  });

  it("tampoco llegando por otro lado: el producto en una pieza que queda con terminación", async () => {
    branded("Rational");
    const { position, footprint } = kitchen().equipment.e1!;
    const placed: Command = {
      verb: "raw",
      ops: [
        {
          op: "equipment.place",
          id: "nuevo",
          label: "Horno",
          position,
          rotation: 0,
          footprint,
          catalog_id: PRODUCT,
        },
        { op: "finish.set", target: "nuevo", finish: { material: "cobre" } },
      ],
    };
    const swapped: Command = {
      verb: "raw",
      ops: [
        { op: "finish.set", target: "e2", finish: { material: "cobre" } },
        { op: "equipment.set", id: "e2", patch: { catalog_id: PRODUCT } },
      ],
    };
    for (const command of [placed, swapped]) {
      await expect(propose(command, {}, ana, resolveCommand)).rejects.toMatchObject({
        status: 422,
        message: expect.stringContaining("es un producto de marca y no se modifica"),
      });
    }
  });

  it("un archivo 3D sin marca y el piso sí se cambian", async () => {
    branded(null);
    const answer = await propose(copper("e1"), {}, ana, resolveCommand);
    expect(answer).toMatchObject({ kind: "proposed", said: expect.stringMatching(/^Cobre en/) });
    branded("Rational");
    const floor = await propose(copper("*:floor"), {}, ana, resolveCommand);
    expect(floor).toMatchObject({ kind: "proposed" });
  });
});
