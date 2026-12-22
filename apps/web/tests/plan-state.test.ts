import { emptyDoc } from "@arquiagent/plan-core";
import { describe, expect, it } from "vitest";

import {
  changedIds,
  type IntentRow,
  pendingProposal,
  type ProposalRow,
  readDetails,
  type RevisionLink,
  toMessages,
  undoTarget,
  withProposal,
} from "../lib/plans/state";

const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const R1 = uuid(1);
const R2 = uuid(2);
const R3 = uuid(3);
const R4 = uuid(4);

const revision = (
  id: string,
  seq: number,
  parent: string | null,
  copied?: string,
): RevisionLink => ({
  id,
  seq,
  parent_id: parent,
  based_on: copied ? { plan: copied } : {},
});
const PLAN = { kind: "plan", rotation_deg: 0 };
const intent = (id: string, revisionId: string, said = "corre la puerta"): IntentRow => ({
  id,
  revision_id: revisionId,
  transcript: said,
  snapshot_path: null,
  selected_entity_ids: [],
  created_by: null,
  created_at: "2026-12-11T20:00:00Z",
});
const ADD_WALL = {
  op: "wall.add",
  id: "wall_1",
  a: { x: 0, y: 0 },
  b: { x: 3000, y: 0 },
  thickness: 150,
  kind: "existing",
};
const proposal = (id: string, over: Partial<ProposalRow>): ProposalRow => ({
  id,
  intent_id: null,
  revision_id: R1,
  resulting_revision_id: null,
  status: "pending",
  ops: [ADD_WALL],
  reading: "Puse un muro",
  details: {},
  created_at: "2026-12-11T20:00:10Z",
  ...over,
});

describe("propuesta pendiente", () => {
  it("es la última respuesta, hecha sobre la versión vigente", () => {
    const rows = [proposal("p1", { intent_id: "i1" }), proposal("p2", { intent_id: "i2" })];
    expect(pendingProposal(R1, rows)?.id).toBe("p2");
  });

  it.each([
    ["ya se decidió", { status: "accepted" as const }],
    ["el plano cambió en otra pantalla", { revision_id: R2 }],
    ["solo preguntaba, sin cambios", { ops: [] }],
    ["trae operaciones que no existen", { ops: [{ op: "wall.explode" }] }],
  ])("no hay ninguna si %s", (_why, over) => {
    expect(pendingProposal(R1, [proposal("p2", over)])).toBeNull();
  });

  it("no revive una anterior cuando la última ya se decidió", () => {
    const rows = [proposal("p1", {}), proposal("p2", { status: "rejected" })];
    expect(pendingProposal(R1, rows)).toBeNull();
  });

  it("se aplica sobre el plano y marca lo que cambió", () => {
    const before = emptyDoc();
    const after = withProposal(before, proposal("p", {}));
    expect(after && changedIds(before, after)).toEqual(["wall_1"]);
    expect(after && changedIds(after, after)).toEqual([]);
  });

  it("devuelve null si ya no calza con el plano", () => {
    const ops = [{ op: "wall.delete", id: "no_existe" }];
    expect(withProposal(emptyDoc(), proposal("p", { ops }))).toBeNull();
  });
});

describe("deshacer", () => {
  it("vuelve a la versión anterior", () => {
    expect(undoTarget([revision(R1, 1, null), revision(R2, 2, R1)])).toBe(R1);
  });

  it("no rebota: deshacer dos veces retrocede dos versiones", () => {
    const chain = [revision(R1, 1, null), revision(R2, 2, R1), revision(R3, 3, R2)];
    const once = [...chain, revision(R4, 4, R3, R2)];
    expect(undoTarget(chain)).toBe(R2);
    expect(undoTarget(once)).toBe(R1);
  });

  it("restaurar la versión anterior no es deshacer: después se vuelve a lo que había", () => {
    const chain = [revision(R1, 1, null), revision(R2, 2, R1), revision(R3, 3, R2)];
    const restored = { ...revision(R4, 4, R3), based_on: { plan: R2, restored: true } };
    expect(undoTarget([...chain, restored])).toBe(R3);
    const two = { ...revision(R3, 3, R2), based_on: { plan: R1, restored: true } };
    expect(undoTarget([revision(R1, 1, null), revision(R2, 2, R1), two])).toBe(R2);
  });

  it("no hay nada que deshacer en la primera versión", () => {
    expect(undoTarget([revision(R1, 1, null)])).toBeNull();
    expect(undoTarget([])).toBeNull();
  });
});

describe("conversación", () => {
  const outcome = (row: ProposalRow, revisions: RevisionLink[], pending: string | null = null) =>
    toMessages([intent("i1", R1)], [row], revisions, pending)[0]?.reply?.outcome;
  const accepted = proposal("p1", {
    intent_id: "i1",
    status: "accepted",
    resulting_revision_id: R2,
  });

  it("dice qué pasó con cada respuesta", () => {
    const revisions = [revision(R1, 1, null), revision(R2, 2, R1)];
    expect(outcome(accepted, revisions)).toBe("accepted");
    expect(outcome(proposal("p1", { intent_id: "i1" }), revisions, "p1")).toBe("pending");
    expect(outcome(proposal("p1", { intent_id: "i1", status: "rejected" }), revisions)).toBe(
      "undone",
    );
  });

  it("marca como deshecho lo que se aceptó y después se deshizo", () => {
    const undone = [revision(R1, 1, null), revision(R2, 2, R1), revision(R3, 3, R2, R1)];
    expect(outcome(accepted, undone)).toBe("undone");
  });

  it("deja el mensaje sin respuesta cuando todavía no la hay", () => {
    expect(toMessages([intent("i1", R1)], [], [], null)[0]?.reply).toBeNull();
  });

  it("guarda de qué pieza hablaba; con un botón no, porque el texto ya la nombra", () => {
    const row = { ...intent("i1", R1), selected_entity_ids: ["e1"] };
    const about = (source: "button" | "phrase") => {
      const order = { commands: [{ verb: "delete", id: "e1" }], view: PLAN, source };
      const reply = proposal("p1", { intent_id: "i1", details: { order } });
      return toMessages([row], [reply], [], null)[0]?.about;
    };
    expect(toMessages([row], [], [], null)[0]?.about).toEqual(["e1"]);
    expect(about("phrase")).toEqual(["e1"]);
    expect(about("button")).toEqual([]);
  });

  it("aguanta detalles viejos o dañados", () => {
    expect(readDetails(null).questions).toEqual([]);
    expect(readDetails({ warnings: ["ojo"], questions: "roto" })).toMatchObject({
      warnings: ["ojo"],
      questions: [],
    });
  });
});
