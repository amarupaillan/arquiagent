import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { boundsOf } from "../../src/component/shape.ts";
import { buildModelFromSolids } from "../../src/engine/build.ts";
import { measure } from "../../src/engine/measure.ts";
import { locateSculta } from "../../src/engine/run.ts";
import { toSculta } from "../../src/engine/sculta.ts";
import { equipmentSolids } from "../../src/equipment.ts";
import { placeModels } from "../../src/library.ts";
import { planSolids } from "../../src/solids.ts";
import { equipment } from "../equipment/helpers.ts";
import { room } from "../room.ts";
import { changed, expectSound, partsOf } from "./helpers.ts";

const mixed = changed("estantería", {
  shelf: { count: 4 },
  shelf_1: { surface: { kind: "grid", pitch: 100 } },
  shelf_3: { surface: { kind: "perforated", pitch: 100 } },
  shelf_4: { surface: { kind: "hooks" } },
});

const engine = ((): string | undefined => {
  try {
    return locateSculta();
  } catch {
    return undefined;
  }
})();

describe("a part made of many pieces, out of the viewer", () => {
  it("is one part of the script, joined", () => {
    const [grid] = partsOf(mixed, "shelf_1");
    const { script, names } = toSculta([grid!]);
    expect(script).toContain("p0 = union([extrude2d(");
    expect([...names.values()]).toEqual(["e1/shelf_1"]);
  });

  it("is measured as the sum of its pieces", () => {
    const [grid] = partsOf(mixed, "shelf_1");
    const { min, max } = measure(grid!);
    const { x, y, z } = boundsOf([grid!.shape]);
    expect([min.x, max.x, min.y, max.y, min.z, max.z]).toEqual([...x, ...y, ...z]);
  });

  it("goes up with the floor of its room, and turns with the piece", () => {
    const at = (floor_z: number) =>
      planSolids(
        room({
          spaces: {
            r1: { id: "r1", name: "Cocina", anchor: { x: 5000, y: 3000 }, floor_z },
          },
          equipment: {
            e1: { ...mixed, position: { x: 2000, y: 2000 }, rotation: 30, height: 1800 },
          },
        }),
      ).solids.filter((s) => s.part === "shelf_1");
    const [low, high] = [boundsOf([at(0)[0]!.shape]), boundsOf([at(150)[0]!.shape])];
    expect(high.z[0] - low.z[0]).toBeCloseTo(150);
    expect(high.x[0]).toBeCloseTo(low.x[0]);
    expectSound(at(150));
  });

  it("a file of the library stands on its lowest edge", () => {
    const solids = partsOf(mixed, "shelf_1");
    const piece = { ...equipment("x"), catalog_id: "c1" };
    const bounds = { min: [0, 0, 0], max: [1, 1, 1] } as const;
    const [model] = placeModels(
      { equipment: { e1: piece } },
      solids,
      new Map([["c1", { url: "u", bounds }]]),
    );
    expect(model?.matrix[13]).toBeCloseTo(boundsOf(solids.map((s) => s.shape)).z[0] / 1000);
  });

  // Needs the Sculta program: without it this is not checked.
  it.skipIf(engine === undefined)(
    "the engine builds it as asked, with nothing turned into a plain box",
    async () => {
      const filters = changed("campana mural", {
        filter: { surface: { kind: "bars", pitch: 60 } },
      });
      const all = [
        ...equipmentSolids(mixed).solids,
        ...equipmentSolids({ ...filters, id: "e2", rotation: 30, position: { x: 3000, y: 0 } })
          .solids,
      ];
      const { report } = await buildModelFromSolids(all, {
        outDir: mkdtempSync(join(tmpdir(), "parts-")),
        formats: ["glb"],
      });
      expect(report.fallbacks).toEqual([]);
      expect(report.solids).toHaveLength(all.length);
    },
    60_000,
  );
});
