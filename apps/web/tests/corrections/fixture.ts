import { randomUUID } from "node:crypto";

import type { Command, Correction } from "@arquiagent/plan-contract";

export const ORG_A = "11111111-1111-4111-8111-111111111111";
export const ORG_B = "22222222-2222-4222-8222-222222222222";
export const NOW = new Date("2026-12-22T12:00:00Z");

export const daysAgo = (days: number): string =>
  new Date(NOW.getTime() - days * 86_400_000).toISOString();

export const moveBy = (direction: "left" | "right" | "up" | "down", mm = 500): Command => ({
  verb: "move_by",
  id: "e2",
  direction,
  mm,
});

export function correction(
  said: string,
  more: Partial<Correction> & { understood?: Command; right?: Command } = {},
): Correction {
  const { understood = moveBy("right"), right, ...rest } = more;
  return {
    id: randomUUID(),
    org_id: ORG_A,
    project_id: "33333333-3333-4333-8333-333333333333",
    user_id: "44444444-4444-4444-8444-444444444444",
    app: "arquiagent",
    at: daysAgo(1),
    surface: "plan",
    asked: { transcript: said, stroke_ids: [], selected: [{ id: "e2", type: "equipment" }] },
    context: { revision_id: null, entity_types: ["equipment"] },
    agent: {
      model: "claude-haiku-5-5",
      skills: [],
      similar_ids: [],
      understood: "",
      command: understood,
      ops: [],
    },
    outcome: right ? "corrected" : "accepted",
    ...(right ? { final: { command: right, ops: [], revision_id: null } } : {}),
    ...rest,
  };
}
