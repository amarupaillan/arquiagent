import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { materialOf } from "../../src/materials.ts";
import type { Vec2, Vec3 } from "../../src/types.ts";
import { faceUvs, orientationOf, perimeterAnchor, uvFor } from "../../src/uv.ts";
import { boxMesh, quad } from "./helpers.ts";

const tile = materialOf("ceramica_blanca_30x60")!;
const { w, h } = tile.texture!.tile_mm;
/** uv back in millimetres on the face. */
const mm = (p: Vec3, n: Vec3, rotation?: number, anchor?: number): [number, number] => {
  const [u, v] = uvFor(p, n, { rotation }, tile, anchor);
  return [u * w, v * h];
};
const at = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** Faces of a room seen from inside. The normal points at the viewer. */
const NORTH = at(0, 1, 0);
const EAST = at(-1, 0, 0);
const SOUTH = at(0, -1, 0);
const WEST = at(1, 0, 0);

describe("uvFor", () => {
  it("measures a 300 x 600 tile in real millimetres", () => {
    const { tile_w, tile_h } = tile.texture!.params!;
    expect([tile_w, tile_h]).toEqual([300, 600]);
    const a = mm(at(0, 0, 0), NORTH);
    const b = mm(at(300, 0, 600), NORTH);
    expect(b[0] - a[0]).toBeCloseTo(300, 6);
    expect(b[1] - a[1]).toBeCloseTo(600, 6);
  });

  it.each([
    ["north wall, walking east", NORTH, at(100, 0, 0)],
    ["east wall, walking south", EAST, at(0, 100, 0)],
    ["south wall, walking west", SOUTH, at(-100, 0, 0)],
    ["west wall, walking north", WEST, at(0, -100, 0)],
  ])("reads left to right from inside the room: %s", (_, normal, step) => {
    const a = mm(at(0, 0, 0), normal);
    const b = mm(step, normal);
    expect(b[0] - a[0]).toBeCloseTo(100, 6);
    expect(mm(at(0, 0, 50), normal)[1]).toBeCloseTo(50, 6);
  });

  it("is never mirrored nor stretched, whatever the slope", () => {
    const angle = fc.double({ min: 0, max: Math.PI * 2, noNaN: true });
    const height = fc.double({ min: -1, max: 1, noNaN: true });
    fc.assert(
      fc.property(angle, height, fc.integer({ min: -360, max: 360 }), (a, nz, rotation) => {
        const r = Math.sqrt(1 - nz * nz);
        const n = at(r * Math.cos(a), r * Math.sin(a), nz);
        // Two perpendicular steps on the face. Real space is (x, -y, z), right-handed.
        const s = Math.abs(nz) < 0.9 ? at(n.y / r, -n.x / r, 0) : unit(at(n.z, 0, -n.x));
        const t = cross(n, s);
        const o = mm(at(0, 0, 0), n, rotation);
        const p = mm(at(s.x * 100, s.y * 100, s.z * 100), n, rotation);
        const q = mm(at(t.x * 100, t.y * 100, t.z * 100), n, rotation);
        const du = [p[0] - o[0], p[1] - o[1]] as const;
        const dv = [q[0] - o[0], q[1] - o[1]] as const;
        expect(Math.hypot(...du)).toBeCloseTo(100, 4);
        expect(Math.hypot(...dv)).toBeCloseTo(100, 4);
        expect(du[0] * dv[0] + du[1] * dv[1]).toBeCloseTo(0, 2);
        // `t` was made with a left-handed cross product, so the real one is its opposite.
        expect(du[0] * dv[1] - du[1] * dv[0]).toBeCloseTo(-10_000, 1);
      }),
    );
  });

  it("puts floors and ceilings on the plan axes", () => {
    expect(mm(at(300, 0, 0), at(0, 0, 1))[0]).toBeCloseTo(300, 6);
    expect(mm(at(0, 300, 0), at(0, 0, 1))[1]).toBeCloseTo(-300, 6);
    expect(mm(at(300, 0, 0), at(0, 0, -1))[0]).toBeCloseTo(300, 6);
    expect(mm(at(0, 300, 0), at(0, 0, -1))[1]).toBeCloseTo(300, 6);
  });

  it("does not flicker between two layouts on a face at 45 degrees", () => {
    const c = Math.SQRT1_2;
    const p = at(1234, 777, 900);
    const a = mm(p, at(c, 0, c + 1e-9));
    const b = mm(p, at(c, 0, c - 1e-9));
    expect(a[0]).toBeCloseTo(b[0], 3);
    expect(a[1]).toBeCloseTo(b[1], 3);
  });

  it("turns the pattern counter-clockwise as the viewer sees it", () => {
    // What was along u now climbs the wall.
    const [u, v] = mm(at(0, 0, 100), NORTH, 90);
    expect(u).toBeCloseTo(100, 6);
    expect(v).toBeCloseTo(0, 6);
  });
});

describe("continuity", () => {
  it("keeps the joints aligned on both sides of an opening and over it", () => {
    // Three separate pieces of the same wall: before the door, over it, after it.
    const look = () => ({ material: tile });
    const before = faceUvs(quad({ x: 0, y: 0 }, { x: 910, y: 0 }, 0, 2400), look);
    const over = faceUvs(quad({ x: 910, y: 0 }, { x: 1730, y: 0 }, 2050, 2400), look);
    const after = faceUvs(quad({ x: 1730, y: 0 }, { x: 3000, y: 0 }, 0, 2400), look);
    expect(before[2]).toBeCloseTo(over[0]!, 5); // u at x = 910
    expect(over[2]).toBeCloseTo(after[0]!, 5); // u at x = 1730
    expect(before[5]).toBeCloseTo(over[5]!, 5); // v at the top
  });

  const room: Vec2[] = [
    { x: 130, y: 70 },
    { x: 4210, y: 70 },
    { x: 4210, y: 2990 },
    { x: 2015, y: 2990 },
    { x: 2015, y: 1777 },
    { x: 130, y: 1777 },
  ];
  const normals = [NORTH, EAST, SOUTH, WEST, SOUTH, WEST];

  it.each([
    ["one winding", room],
    ["the other", [...room].reverse()],
  ])("carries a tile round every corner of a room, drawn in %s", (_, polygon) => {
    const anchor = perimeterAnchor(polygon, "inside");
    let seams = 0;
    room.forEach((corner, i) => {
      const [n0, n1] = [normals[(i + 5) % 6]!, normals[i]!];
      const p = at(corner.x, corner.y, 500);
      const a = mm(p, n0, 0, anchor(p, n0));
      const b = mm(p, n1, 0, anchor(p, n1));
      expect(b[1]).toBeCloseTo(a[1], 6);
      if (Math.abs(a[0] - b[0]) > 1e-6) seams += 1;
    });
    // A closed loop has to end somewhere: exactly one corner.
    expect(seams).toBe(1);
  });

  it("carries a tile round a column seen from outside", () => {
    const column = [
      { x: 0, y: 0 },
      { x: 250, y: 0 },
      { x: 250, y: 400 },
      { x: 0, y: 400 },
    ];
    const anchor = perimeterAnchor(column, "outside");
    const p = at(250, 400, 10);
    const front = mm(p, at(0, 1, 0), 0, anchor(p, at(0, 1, 0)));
    const right = mm(p, at(1, 0, 0), 0, anchor(p, at(1, 0, 0)));
    expect(front[0]).toBeCloseTo(right[0], 6);
  });
});

describe("faceUvs", () => {
  it("gives a pair per triangle corner, equal to uvFor", () => {
    const mesh = quad({ x: 0, y: 0 }, { x: 0, y: 900 }, 0, 900);
    const uvs = faceUvs(mesh, () => ({ material: tile }));
    expect(uvs).toHaveLength(12);
    // a to b walks south and turns right-handed in plan axes: normal (1, 0, 0).
    const [u, v] = uvFor(at(0, 900, 900), at(1, 0, 0), undefined, tile);
    expect(uvs[4]).toBeCloseTo(u, 5);
    expect(uvs[5]).toBeCloseTo(v, 5);
  });

  it("gives the same answer whichever way the triangles of a closed piece wind", () => {
    const box = boxMesh(500, 700, 900);
    const flipped = { ...box, indices: Uint32Array.from(box.indices).reverse() };
    expect([orientationOf(box), orientationOf(flipped)].sort()).toEqual([-1, 1]);
    const uvs = faceUvs(box, () => ({ material: tile }));
    const back = faceUvs(flipped, () => ({ material: tile }));
    const last = box.indices.length - 1;
    for (let c = 0; c <= last; c += 1) {
      expect(back[(last - c) * 2]).toBeCloseTo(uvs[c * 2]!, 5);
      expect(back[(last - c) * 2 + 1]).toBeCloseTo(uvs[c * 2 + 1]!, 5);
    }
  });
});

function cross(a: Vec3, b: Vec3): Vec3 {
  return at(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
}
function unit(a: Vec3): Vec3 {
  const l = Math.hypot(a.x, a.y, a.z);
  return at(a.x / l, a.y / l, a.z / l);
}
