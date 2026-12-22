import { randomUUID } from "node:crypto";

import type { Command } from "@arquiagent/plan-contract";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Member } from "../lib/auth/session";
import { corrections } from "../lib/corrections/store";
import { proposeCommand } from "../lib/plans/commands";
import { learnWrong } from "../lib/plans/learning";
import { PLAN_VIEW } from "../lib/plans/run-command";
import { viewOf } from "../lib/plans/state";
import { createPlan, type Db, decide, loadPlan, type PlanSnapshot } from "../lib/plans/store";
import { FakeDb } from "./fake-db";
import { kitchen, stubResolve } from "./stub-resolve";

vi.mock("server-only", () => ({}));

const ana: Member = {
  userId: randomUUID(),
  orgId: randomUUID(),
  role: "architect",
  email: undefined,
  displayName: null,
};
const move: Command = { verb: "move_by", id: "e1", direction: "right", mm: 100 };

let base: FakeDb;
let planId: string;
const db = (): Db => base.as(ana.userId) as unknown as Db;
const plan = async (): Promise<PlanSnapshot> => (await loadPlan(db(), planId, ana.orgId))!;
const seen = async (): Promise<string> => {
  const now = await plan();
  return viewOf(now.current?.id ?? null, now.pendingId);
};

beforeEach(async () => {
  base = new FakeDb();
  planId = await createPlan(db(), ana, "Cocina");
  base.insert("revision", ana.userId, {
    project_id: planId,
    kind: "plan",
    seq: 1,
    parent_id: null,
    based_on: {},
    doc: kitchen(),
  });
});

/** Lo que deja anotado `takeOrder` al entender una frase. */
async function noted(over: { ops?: [] } = {}): Promise<string> {
  const id = randomUUID();
  await corrections().add({
    id,
    org_id: ana.orgId,
    project_id: randomUUID(),
    user_id: ana.userId,
    app: "arquiagent",
    at: new Date().toISOString(),
    surface: "plan",
    asked: { transcript: "córrelo para la puerta", stroke_ids: [], selected: [] },
    context: { revision_id: null, entity_types: [] },
    agent: {
      model: "reglas",
      skills: [],
      similar_ids: [],
      understood: "",
      ops: over.ops ?? [{ op: "wall.delete", id: "w1" }],
    },
    outcome: "pending",
  });
  return id;
}
const phrase = async (correctionId?: string, command: Command = move): Promise<unknown> =>
  proposeCommand(
    db(),
    ana,
    planId,
    {
      commands: [command],
      view: PLAN_VIEW,
      said: "córrelo para la puerta",
      seen: await seen(),
      selected: [],
      source: "phrase",
      ...(correctionId ? { correctionId } : {}),
    },
    stubResolve,
  );
const saved = async (id: string) =>
  (await corrections().list(ana.orgId)).find((item) => item.id === id);
const say = async (decision: "aceptar" | "deshacer"): Promise<void> =>
  decide(db(), ana, planId, decision, await seen());

describe("lo que se aprende de cada frase", () => {
  it("anota que estaba bien cuando la acepta", async () => {
    const id = await noted();
    await phrase(id);
    await say("aceptar");
    expect((await saved(id))?.outcome).toBe("accepted");
  });

  it("también cuando la acepta al seguir con otra cosa", async () => {
    const id = await noted();
    await phrase(id);
    await phrase(undefined, { verb: "delete", id: "e1" });
    expect((await saved(id))?.outcome).toBe("accepted");
  });

  it("anota que la deshizo, pendiente o ya aceptada", async () => {
    const [first, second] = [await noted(), await noted()];
    await phrase(first);
    await say("deshacer");
    expect((await saved(first))?.outcome).toBe("undone");
    await phrase(second);
    await say("aceptar");
    await say("deshacer");
    expect((await saved(second))?.outcome).toBe("undone");
  });

  it("una pregunta contestada guarda la orden que valió", async () => {
    const id = await noted({ ops: [] });
    await phrase(id);
    await say("aceptar");
    const correction = await saved(id);
    expect(correction?.outcome).toBe("answered");
    expect(correction?.final?.command).toEqual(move);
  });

  it("no era eso: guarda qué estaba mal y, al aceptar lo siguiente, lo que sí era", async () => {
    const id = await noted();
    await phrase(id);
    const wrongOne = (await plan()).pendingId!;
    await say("deshacer");
    await learnWrong(ana.orgId, await plan(), wrongOne, "direction");
    expect(await saved(id)).toMatchObject({ outcome: "corrected", wrong: "direction" });
    expect((await saved(id))?.final).toBeUndefined();

    const left: Command = { ...move, direction: "left" };
    await phrase(undefined, left);
    await say("aceptar");
    const now = await plan();
    expect(await saved(id)).toMatchObject({
      outcome: "corrected",
      wrong: "direction",
      final: { command: left, revision_id: now.current?.id },
    });
  });

  it("no toca lo de otra organización aunque le pasen su id", async () => {
    const id = await noted();
    await phrase(id);
    const pending = (await plan()).pendingId!;
    await learnWrong(randomUUID(), await plan(), pending, "piece");
    expect((await saved(id))?.outcome).toBe("pending");
  });

  it("un cambio con botones no anota nada y se acepta igual", async () => {
    await phrase();
    await say("aceptar");
    expect((await plan()).current?.seq).toBe(2);
  });
});
