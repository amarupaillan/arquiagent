import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { resolveFinish, splitAtHeight } from "../../src/finishes.ts";
import { emptyScene, type Finish, type SceneDoc } from "../../src/scene.ts";
import { orientationOf } from "../../src/uv.ts";
import { boxMesh, meshArea, solid, vertex } from "./helpers.ts";

const scene = (materials: Record<string, string>): SceneDoc => ({
  ...emptyScene("p"),
  materials: Object.fromEntries(
    Object.entries(materials).map(([k, material]): [string, Finish] => [k, { material }]),
  ),
});

describe("resolveFinish", () => {
  const wall = solid({ id: "w3" });
  const ctx = { spacesOf: () => ["sp1"] };
  const layers: [string, string][] = [
    ["w3:left", "roble"],
    ["w3", "granito_gris"],
    ["sp1:walls", "ceramica_blanca_20x20"],
  ];

  it("takes the most exact target and falls back one by one", () => {
    for (let i = 0; i < layers.length; i += 1) {
      const found = resolveFinish(scene(Object.fromEntries(layers.slice(i))), wall, "left", ctx);
      expect(found.material.key).toBe(layers[i]![1]);
      expect(found.finish).toEqual({ material: layers[i]![1] });
      expect(found.assumed).toBe(false);
    }
    const none = resolveFinish(scene({}), wall, "left", ctx);
    expect(none).toEqual({ material: none.material, assumed: true });
    expect(none.material.key).toBe("pintura_blanca");
  });

  it("puts face over part, and part over the whole piece", () => {
    const door = solid({ id: "e2/door", entity_type: "equipment", look: "steel" });
    const all = { "e2:left": "roble", "e2/door": "aluminio_negro", e2: "acero_oscuro" };
    expect(resolveFinish(scene(all), door, "left", {}).material.key).toBe("roble");
    expect(resolveFinish(scene(all), door, "right", {}).material.key).toBe("aluminio_negro");
    const other = solid({ id: "e2/top", entity_type: "equipment", look: "steel" });
    expect(resolveFinish(scene(all), other, "right", {}).material.key).toBe("acero_oscuro");
    expect(
      resolveFinish(scene({ ...all, "e2/door:left": "vidrio" }), door, "left", {}).material.key,
    ).toBe("vidrio");
  });

  it("asks the lookup which space each face looks into", () => {
    const both = scene({ "sp1:walls": "roble", "sp2:walls": "granito_gris" });
    const spaces = {
      spacesOf: (_: unknown, face: string) => (face === "left" ? ["sp1"] : ["sp2"]),
    };
    expect(resolveFinish(both, wall, "left", spaces).material.key).toBe("roble");
    expect(resolveFinish(both, wall, "right", spaces).material.key).toBe("granito_gris");
  });

  it("keeps the finish of a space on its own kind of face", () => {
    const s = scene({
      "sp1:walls": "roble",
      "sp1:floor": "gres_rojo_20x20",
      "sp1:ceiling": "cielo_americano_60x60",
    });
    const key = (type: "floor" | "ceiling" | "equipment", face: "top" | "bottom") =>
      resolveFinish(s, solid({ id: "x", entity_type: type, look: type }), face, ctx).material.key;
    expect(key("floor", "top")).toBe("gres_rojo_20x20");
    expect(key("ceiling", "bottom")).toBe("cielo_americano_60x60");
    expect(key("ceiling", "top")).toBe("cielo_yeso_carton");
    expect(key("equipment", "top")).toBe("sin_definir");
    expect(resolveFinish(s, wall, "top", ctx).material.key).toBe("pintura_blanca");
  });

  it("paints a reveal under the id of its opening", () => {
    const s = scene({ "p1:reveal": "aluminio_negro", w3: "roble" });
    expect(resolveFinish(s, wall, "reveal", { cut: "p1" }).material.key).toBe("aluminio_negro");
    expect(resolveFinish(s, wall, "reveal", { cut: "p2" }).material.key).toBe("roble");
  });

  it("does not break with a finish that left the catalogue", () => {
    const s = scene({ "w3:left": "constructor", w3: "roble" });
    expect(resolveFinish(s, wall, "left", {}).material.key).toBe("roble");
  });
});

describe("splitAtHeight", () => {
  const box = boxMesh(3000, 120, 2700);

  it("stops the tiles at 2.10 m on the chosen faces only", () => {
    const { below, above } = splitAtHeight(box, 2100, (g) => g.face === "left");
    const area = (m: typeof box, face: string) =>
      meshArea({
        ...m,
        indices: m.indices.slice(
          ...((g) => (g ? [g.start, g.start + g.count] : [0, 0]))(
            m.groups.find((x) => x.face === face),
          ),
        ),
      });
    expect(area(below, "left")).toBeCloseTo(3000 * 2100, 3);
    expect(area(above, "left")).toBeCloseTo(3000 * 600, 3);
    expect(area(below, "right")).toBeCloseTo(3000 * 2700, 3);
    expect(above.groups.map((g) => g.face)).toEqual(["left"]);
  });

  it("preserves area, sides and direction for any mesh and height", () => {
    const coord = fc.integer({ min: -3000, max: 3000 });
    const triangle = fc.array(coord, { minLength: 9, maxLength: 9 });
    fc.assert(
      fc.property(fc.array(triangle, { minLength: 1, maxLength: 8 }), coord, (list, z) => {
        const mesh = {
          id: "m",
          positions: Float64Array.from(list.flat()),
          indices: Uint32Array.from({ length: list.length * 3 }, (_, i) => i),
          groups: [{ face: "side" as const, cut: "p1", start: 0, count: list.length * 3 }],
        };
        const { below, above } = splitAtHeight(mesh, z);
        const total = meshArea(mesh);
        expect(Math.abs(meshArea(below) + meshArea(above) - total)).toBeLessThan(
          1e-6 * total + 1e-3,
        );
        for (const g of [...below.groups, ...above.groups]) expect(g.cut).toBe("p1");
        for (let c = 0; c < below.indices.length; c += 1) {
          expect(vertex(below, c).z).toBeLessThanOrEqual(z + 1e-6);
        }
        for (let c = 0; c < above.indices.length; c += 1) {
          expect(vertex(above, c).z).toBeGreaterThanOrEqual(z - 1e-6);
        }
      }),
    );
  });

  it("leaves everything on one side when the plane does not cross", () => {
    expect(splitAtHeight(box, 2700).above.indices).toHaveLength(0);
    expect(meshArea(splitAtHeight(box, 2700).below)).toBeCloseTo(meshArea(box), 3);
    expect(orientationOf(splitAtHeight(box, 2700).below)).toBe(orientationOf(box));
  });
});
