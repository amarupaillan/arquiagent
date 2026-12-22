import type { FaceName, Solid, SolidMesh, Vec2, Vec3 } from "../../src/types.ts";

export const solid = (over: Partial<Solid> & { id: string }): Solid => ({
  entity: over.id.split("/")[0] ?? over.id,
  entity_type: "wall",
  state: "new",
  shape: { kind: "tube", from: { x: 0, y: 0, z: 0 }, to: { x: 0, y: 0, z: 1 }, r0: 1, r1: 1 },
  look: "wall",
  assumed: false,
  hash: "h",
  ...over,
});

/** One flat vertical rectangle, from floor point `a` to `b`, between two heights. */
export function quad(a: Vec2, b: Vec2, z0: number, z1: number, face: FaceName = "left"): SolidMesh {
  return {
    id: "w1",
    positions: new Float64Array([a.x, a.y, z0, b.x, b.y, z0, b.x, b.y, z1, a.x, a.y, z1]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    groups: [{ face, start: 0, count: 6 }],
  };
}

export const vertex = (mesh: SolidMesh, corner: number): Vec3 => {
  const i = (mesh.indices[corner] ?? 0) * 3;
  const p = mesh.positions;
  return { x: p[i] ?? NaN, y: p[i + 1] ?? NaN, z: p[i + 2] ?? NaN };
};

export function meshArea(mesh: SolidMesh): number {
  let sum = 0;
  for (let c = 0; c < mesh.indices.length; c += 3) {
    const [a, b, d] = [vertex(mesh, c), vertex(mesh, c + 1), vertex(mesh, c + 2)];
    const u = [b.x - a.x, b.y - a.y, b.z - a.z] as const;
    const v = [d.x - a.x, d.y - a.y, d.z - a.z] as const;
    sum +=
      Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) /
      2;
  }
  return sum;
}

/** Closed box from the origin. */
export function boxMesh(w: number, d: number, h: number): SolidMesh {
  const positions = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [
    i & 1 ? w : 0,
    i & 2 ? d : 0,
    i & 4 ? h : 0,
  ]);
  const quads: readonly (readonly [FaceName, number, number, number, number])[] = [
    ["bottom", 0, 2, 3, 1],
    ["top", 4, 5, 7, 6],
    ["left", 0, 1, 5, 4],
    ["right", 2, 6, 7, 3],
    ["start", 0, 4, 6, 2],
    ["end", 1, 3, 7, 5],
  ];
  return {
    id: "w1",
    positions: new Float64Array(positions),
    indices: new Uint32Array(quads.flatMap(([, a, b, c, e]) => [a, b, c, a, c, e])),
    groups: quads.map(([face], i) => ({ face, start: i * 6, count: 6 })),
  };
}
