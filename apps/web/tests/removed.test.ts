import { emptyDoc } from "@arquiagent/plan-core";
import { expect, it } from "vitest";

import { changedIds } from "../lib/plans/state";
import { markedForDemolition } from "../lib/plans/removed";

it("distingue lo que se marca para botar de lo que cambia o ya estaba marcado", () => {
  const wall = (id: string, kind: "existing" | "demolish") => ({
    id,
    a: { x: 0, y: 0 },
    b: { x: 1000, y: 0 },
    thickness: 100,
    kind,
  });
  const before = emptyDoc();
  before.walls = { a: wall("a", "existing"), b: wall("b", "existing"), c: wall("c", "demolish") };
  const after = structuredClone(before);
  after.walls.a!.kind = "demolish";
  after.walls.b!.thickness = 200;
  after.walls.c!.thickness = 200;
  expect(markedForDemolition(before, after, changedIds(before, after))).toEqual(["a"]);
});
