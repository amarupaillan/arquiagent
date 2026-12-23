import type { Op } from "@arquiagent/ops-schema";
import type { Doc } from "@arquiagent/plan-core";
import { describe, expect, it } from "vitest";

import { ownCopy } from "../../lib/library/locked.ts";
import { kitchen } from "../understand/fixture.ts";

describe("copia propia de un equipo de marca", () => {
  it("lleva lo que se le pone, y no lo que se le saca a la pieza que ya no está", () => {
    const ops: Op[] = [
      { op: "finish.clear", target: "e2/top" },
      { op: "finish.set", target: "e2/top", finish: { material: "cobre" } },
      { op: "finish.set", target: "*:floor", finish: { material: "gres" } },
    ];
    const made = ownCopy(kitchen() as unknown as Doc, "e2", ops, "copia");
    expect(made.map(({ op }) => op)).toEqual([
      "equipment.remove",
      "equipment.place",
      "finish.set",
      "finish.set",
    ]);
    expect(made[2]).toMatchObject({ target: "copia/top" });
    expect(made[3]).toMatchObject({ target: "*:floor" });
  });
});
