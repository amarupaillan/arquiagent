import { describe, expect, it } from "vitest";

import { diffDocs } from "../src/index.ts";
import { build, fixture, pt } from "./helpers.ts";

describe("diffDocs", () => {
  const before = fixture("cocina-simple");

  it("dos planos iguales no tienen diferencias, aunque cambie el orden de las claves", () => {
    const walls = Object.fromEntries(
      Object.entries(before.walls)
        .reverse()
        .map(([id, wall]) => [id, Object.fromEntries(Object.entries(wall).reverse())]),
    );
    const same = { ...before, walls: walls as unknown as typeof before.walls };
    expect(diffDocs(before, same)).toEqual({
      added: [],
      removed: [],
      changed: [],
      level: [],
      facts: [],
      finishes: [],
      lights: [],
    });
  });

  it("dice qué se agregó, qué se quitó y qué campos cambiaron", () => {
    const after = build(
      [
        { op: "equipment.move", id: "e1", position: pt(3000, 350) },
        { op: "opening.delete", id: "v1" },
        { op: "level.set", patch: { ceiling_h: 2600 } },
        { op: "note.add", id: "n1", position: pt(100, 100), text: "revisar" },
      ],
      before,
    );
    expect(diffDocs(before, after)).toEqual({
      added: [{ collection: "notes", id: "n1" }],
      removed: [{ collection: "openings", id: "v1" }],
      changed: [{ collection: "equipment", id: "e1", fields: ["position"] }],
      level: ["ceiling_h"],
      facts: expect.arrayContaining(["v1.width"]) as unknown,
      finishes: [],
      lights: [],
    });
  });
});
