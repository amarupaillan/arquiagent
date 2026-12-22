import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MATERIALS } from "../../src/materials.ts";
import { emptyScene, SceneDoc, type SceneOp } from "../../src/scene.ts";
import { applySceneOps, orphansOf } from "../../src/scene-ops.ts";
import { solid } from "./helpers.ts";

const start = emptyScene("plan-1");
const set = (target: string, material: string): SceneOp => ({
  op: "finish.set",
  target,
  finish: { material },
});

function run(scene: SceneDoc, ops: readonly SceneOp[]) {
  const result = applySceneOps(scene, ops);
  if (!result.ok) throw new Error(result.message);
  return result;
}

describe("applySceneOps", () => {
  it("sets a finish without touching the scene it was given", () => {
    const frozen = structuredClone(start);
    const { scene } = run(start, [set("w1:left", "roble")]);
    expect(scene.materials).toEqual({ "w1:left": { material: "roble" } });
    expect(start).toEqual(frozen);
    expect(SceneDoc.parse(scene)).toEqual(scene);
  });

  it.each(["marmol_rosa", "constructor", "toString"])("rejects the unknown finish %s", (key) => {
    const result = applySceneOps(start, [set("w1", "roble"), set("w1", key)]);
    expect(result).toEqual({ ok: false, message: expect.stringContaining(key) as string });
  });

  it("suggests finishes that do exist", () => {
    const result = applySceneOps(start, [set("w1", "ceramica blanca")]);
    expect(!result.ok && result.message).toMatch(/Cerámica blanca/);
  });

  it("explains in Spanish what cannot be done", () => {
    const bad: unknown[] = [
      { op: "finish.clear", target: "w1" },
      { op: "camera.delete", id: "constructor" },
      { op: "light.delete", id: "l1" },
      { op: "prop.delete", id: "x" },
      { op: "finish.set", target: "w1:techo", finish: { material: "roble" } },
      { op: "finish.set", target: "w1", finish: { material: "roble", up_to_z: 0 } },
      { op: "wall.delete", id: "w1" },
      null,
    ];
    for (const op of bad) {
      const result = applySceneOps(start, [op as SceneOp]);
      expect(result.ok).toBe(false);
      expect(!result.ok && result.message).toMatch(/^(No|La) .*\.$/);
    }
  });

  const id = fc.constantFrom("a", "b", "constructor");
  const point = fc.record({ x: fc.integer(), y: fc.integer(), z: fc.integer() }).map((p) => ({
    x: p.x % 9000,
    y: p.y % 9000,
    z: p.z % 9000,
  }));
  const op: fc.Arbitrary<SceneOp> = fc.oneof(
    fc.record({
      op: fc.constant("finish.set" as const),
      target: fc.constantFrom("w1", "w1:left", "sp1:walls", "constructor"),
      finish: fc.record(
        {
          material: fc.constantFrom(...Object.keys(MATERIALS)),
          rotation: fc.integer({ min: -360, max: 360 }),
          up_to_z: fc.integer({ min: 1, max: 3000 }),
        },
        { requiredKeys: ["material"] },
      ),
    }),
    fc.record({
      op: fc.constant("finish.clear" as const),
      target: fc.constantFrom("w1", "w1:left", "sp1:walls", "constructor"),
    }),
    fc.record({
      op: fc.constant("light.set" as const),
      light: fc.record({
        id,
        kind: fc.constantFrom("spot" as const, "sun" as const),
        position: point,
        power: fc.integer({ min: 0, max: 10 }),
      }),
    }),
    fc.record({
      op: fc.constant("camera.set" as const),
      camera: fc.record({
        id,
        name: fc.constantFrom("Entrada", "Cocina"),
        position: point,
        target: point,
        fov_deg: fc.integer({ min: 10, max: 120 }),
      }),
    }),
    fc.record({
      op: fc.constant("prop.set" as const),
      prop: fc.record({
        id,
        asset_id: id,
        position: point,
        rotation: fc.integer({ min: -360, max: 360 }),
        provisional: fc.constant(true as const),
      }),
    }),
    fc.record({
      op: fc.constantFrom(
        "light.delete" as const,
        "camera.delete" as const,
        "prop.delete" as const,
      ),
      id,
    }),
  );

  it("undoes exactly, and redoes", () => {
    let applied = 0;
    fc.assert(
      fc.property(fc.array(op, { maxLength: 12 }), fc.array(op, { maxLength: 12 }), (a, b) => {
        // Keep the operations that are valid at their turn.
        const valid = (from: SceneDoc, ops: readonly SceneOp[]) => {
          let scene = from;
          return ops.filter((one) => {
            const result = applySceneOps(scene, [one]);
            if (result.ok) scene = result.scene;
            return result.ok;
          });
        };
        const before = run(start, valid(start, a)).scene;
        const ops = valid(before, b);
        applied += ops.length;
        const after = run(before, ops);
        const undone = run(after.scene, after.inverse);
        expect(undone.scene).toEqual(before);
        expect(run(undone.scene, undone.inverse).scene).toEqual(after.scene);
      }),
    );
    expect(applied).toBeGreaterThan(50);
  });
});

describe("orphansOf", () => {
  const solids = [
    solid({
      id: "w1",
      shape: {
        kind: "prism",
        footprint: [],
        edge_faces: [],
        z0: 0,
        z1: 1,
        cuts: [{ id: "v1", s0: 0, s1: 1, z0: 0, z1: 1 }],
      },
    }),
    solid({ id: "e2/door", entity_type: "equipment" }),
  ];
  const scene = run(
    start,
    ["w1:left", "w9:left", "e2", "e2/door", "e2/drawer", "v1:reveal", "sp1:walls"].map((t) =>
      set(t, "roble"),
    ),
  ).scene;

  it("finds the targets whose piece is gone", () => {
    expect(orphansOf(scene, solids, ["sp1"])).toEqual(["w9:left", "e2/drawer"]);
    expect(orphansOf(scene, solids, [])).toEqual(["w9:left", "e2/drawer", "sp1:walls"]);
  });

  it("does not accuse a space when nobody said which ones there are", () => {
    expect(orphansOf(scene, solids)).toEqual(["w9:left", "e2/drawer"]);
  });
});
