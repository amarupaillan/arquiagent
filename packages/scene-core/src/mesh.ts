import { area2, distance, meetLines, NEAR, triangulate } from "./polygon.ts";
import { heightAt } from "./profile.ts";
import type {
  Cut,
  ExtrusionShape,
  FaceName,
  HeightProfile,
  PrismShape,
  SimpleShape,
  Solid,
  SolidMesh,
  TubeShape,
  Vec2,
  Vec3,
} from "./types.ts";

/**
 * Triangles of a solid, closed and with every triangle facing out.
 *
 * Inside this file the axes are right-handed (x right, y UP on the page, z up); `Builder` turns them
 * back into plan axes at the end. A triangle that faces out here also faces out in glTF.
 *
 * Prisms are closed by construction. Every vertical plane where something changes (the side of an
 * opening, a break of the ceiling) cuts all the faces it meets, and so does every horizontal one in
 * the faces of a wall. Two faces that share an edge are therefore cut at the same points.
 */
export function meshSolid(solid: Pick<Solid, "id" | "shape">): SolidMesh {
  const { shape } = solid;
  const known = meshes.get(shape);
  if (known !== undefined) return { ...known, id: solid.id };
  const mesh =
    shape.kind === "group"
      ? merged(solid.id, shape.shapes.map(meshSimple))
      : { ...meshSimple(shape), id: solid.id };
  meshes.set(shape, mesh);
  return mesh;
}

function meshSimple(shape: SimpleShape): SolidMesh {
  const build = new Builder();
  if (shape.kind === "prism") meshPrism(shape, build);
  else if (shape.kind === "extrusion") meshExtrusion(shape, build);
  else meshTube(shape, build);
  return build.finish("");
}

/**
 * Several closed meshes as one. Each keeps its own vertices, so all stay closed where they touch, and
 * the same face of all of them is one group: a hundred rods are drawn at once.
 */
function merged(id: string, all: readonly SolidMesh[]): SolidMesh {
  const positions = new Float64Array(all.reduce((n, m) => n + m.positions.length, 0));
  const faces = new Map<FaceName, number[]>();
  let first = 0;
  for (const mesh of all) {
    positions.set(mesh.positions, first * 3);
    for (const { face, start, count } of mesh.groups) {
      const own = faces.get(face) ?? [];
      faces.set(face, own);
      for (let i = start; i < start + count; i += 1) own.push(first + (mesh.indices[i] as number));
    }
    first += mesh.positions.length / 3;
  }
  const indices: number[] = [];
  const groups = [...faces].map(([face, own]) => {
    const start = indices.length;
    for (const i of own) indices.push(i);
    return { face, start, count: own.length };
  });
  return { id, positions, indices: Uint32Array.from(indices), groups };
}

/** Shapes never change once made, and the check of the plan, the viewer and the photo all ask. */
const meshes = new WeakMap<Solid["shape"], SolidMesh>();

/** Signed volume in mm³. Positive when the faces look out. */
export function meshVolume(mesh: Pick<SolidMesh, "positions" | "indices">): number {
  const { positions: p, indices } = mesh;
  let sum = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => 3 * (indices[t + k] as number)) as [
      number,
      number,
      number,
    ];
    const at = (i: number): number => p[i] as number;
    const [ax, ay, az] = [at(a), -at(a + 1), at(a + 2)];
    const [bx, by, bz] = [at(b), -at(b + 1), at(b + 2)];
    const [cx, cy, cz] = [at(c), -at(c + 1), at(c + 2)];
    sum += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
  }
  return sum / 6;
}

/** Edges that are not shared by two triangles that run opposite ways. Zero when it is closed. */
export function openEdges(mesh: Pick<SolidMesh, "indices">): number {
  const balance = new Map<string, number>();
  for (let t = 0; t < mesh.indices.length; t += 3) {
    for (let k = 0; k < 3; k += 1) {
      const a = mesh.indices[t + k] as number;
      const b = mesh.indices[t + ((k + 1) % 3)] as number;
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      balance.set(key, (balance.get(key) ?? 0) + (a < b ? 1 : -1));
    }
  }
  return [...balance.values()].filter((n) => n !== 0).length;
}

type Tri = readonly [Vec3, Vec3, Vec3];

/**
 * Vertices closer than this on every axis are the same one: the same distance under which the
 * geometry takes two points for one. Far above the rounding error, far below a real gap.
 */
const WELD = NEAR;
/** Cell the vertices are filed in. Much larger than WELD, so one cell is nearly always enough. */
const CELL = 100 * NEAR;

/** The cells that can hold a coordinate within WELD of this one. */
const cellsNear = (n: number): number[] => {
  const low = Math.floor((n - WELD) / CELL);
  const high = Math.floor((n + WELD) / CELL);
  return low === high ? [low] : [low, high];
};

class Builder {
  private readonly cells = new Map<string, number[]>();
  private readonly positions: number[] = [];
  private readonly faces = new Map<string, { face: FaceName; cut?: string; indices: number[] }>();

  private vertex(point: Vec3): number {
    const p = { x: point.x, y: point.y === 0 ? 0 : -point.y, z: point.z };
    const same = (i: number): boolean =>
      Math.abs((this.positions[i * 3] as number) - p.x) <= WELD &&
      Math.abs((this.positions[i * 3 + 1] as number) - p.y) <= WELD &&
      Math.abs((this.positions[i * 3 + 2] as number) - p.z) <= WELD;
    for (const x of cellsNear(p.x)) {
      for (const y of cellsNear(p.y)) {
        for (const z of cellsNear(p.z)) {
          const found = this.cells.get(`${x},${y},${z}`)?.find(same);
          if (found !== undefined) return found;
        }
      }
    }
    const index = this.positions.length / 3;
    const key = [p.x, p.y, p.z].map((n) => Math.floor(n / CELL)).join(",");
    const filed = this.cells.get(key);
    if (filed === undefined) this.cells.set(key, [index]);
    else filed.push(index);
    this.positions.push(p.x, p.y, p.z);
    return index;
  }

  add(face: FaceName, tri: Tri, cut?: string): void {
    const [a, b, c] = [this.vertex(tri[0]), this.vertex(tri[1]), this.vertex(tri[2])];
    if (a === b || b === c || c === a) return;
    const key = `${face}|${cut ?? ""}`;
    let group = this.faces.get(key);
    if (group === undefined) {
      group = cut === undefined ? { face, indices: [] } : { face, cut, indices: [] };
      this.faces.set(key, group);
    }
    group.indices.push(a, b, c);
  }

  quad(face: FaceName, a: Vec3, b: Vec3, c: Vec3, d: Vec3, cut?: string): void {
    this.add(face, [a, b, c], cut);
    this.add(face, [a, c, d], cut);
  }

  finish(id: string): SolidMesh {
    const indices: number[] = [];
    const groups: { face: FaceName; cut?: string; start: number; count: number }[] = [];
    for (const { face, cut, indices: own } of this.faces.values()) {
      const range = { face, start: indices.length, count: own.length };
      groups.push(cut === undefined ? range : { ...range, cut });
      for (const i of own) indices.push(i);
    }
    return {
      id,
      positions: Float64Array.from(this.positions),
      indices: Uint32Array.from(indices),
      groups,
    };
  }
}

const flip = (p: Vec2): Vec2 => ({ x: p.x, y: -p.y });
const at = (p: Vec2, z: number): Vec3 => ({ x: p.x, y: p.y, z });
const flipProfile = (p: HeightProfile): HeightProfile => ({
  ...p,
  origin: flip(p.origin),
  dir: flip(p.dir),
});

/** Vertical plane: the points whose distance along `n` from `o` is `c`. */
interface Plane {
  readonly o: Vec2;
  readonly n: Vec2;
  readonly c: number;
}

const side = (plane: Plane, p: Vec2): number => {
  const d = (p.x - plane.o.x) * plane.n.x + (p.y - plane.o.y) * plane.n.y - plane.c;
  return Math.abs(d) < NEAR ? 0 : d;
};

/** Point where the segment crosses the plane. The same for `pq` and `qp`, to the last bit. */
function crossing(p: Vec3, q: Vec3, plane: Plane): Vec3 {
  const [a, b] =
    p.x < q.x || (p.x === q.x && (p.y < q.y || (p.y === q.y && p.z < q.z))) ? [p, q] : [q, p];
  const da = side(plane, a);
  const db = side(plane, b);
  const t = da / (da - db);
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
}

function splitTriangles(tris: readonly Tri[], planes: readonly Plane[]): Tri[] {
  let current = [...tris];
  for (const plane of planes) {
    const next: Tri[] = [];
    for (const tri of current) next.push(...splitTriangle(tri, plane));
    current = next;
  }
  return current;
}

function splitTriangle(tri: Tri, plane: Plane): Tri[] {
  const d = tri.map((p) => side(plane, p)) as [number, number, number];
  if (d.every((n) => n >= 0) || d.every((n) => n <= 0)) return [tri];
  const zero = d.indexOf(0);
  if (zero >= 0) {
    const [p, q, r] = [0, 1, 2].map((k) => tri[(zero + k) % 3] as Vec3) as [Vec3, Vec3, Vec3];
    const m = crossing(q, r, plane);
    return [
      [p, q, m],
      [p, m, r],
    ];
  }
  const alone = d.findIndex(
    (n, i) => n > 0 !== (d[(i + 1) % 3] as number) > 0 && n > 0 !== (d[(i + 2) % 3] as number) > 0,
  );
  const [p, q, r] = [0, 1, 2].map((k) => tri[(alone + k) % 3] as Vec3) as [Vec3, Vec3, Vec3];
  const pq = crossing(p, q, plane);
  const pr = crossing(p, r, plane);
  return [
    [p, pq, pr],
    [pq, q, r],
    [pq, r, pr],
  ];
}

const centre = (points: readonly Vec2[]): Vec2 => ({
  x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
  y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
});

function meshPrism(shape: PrismShape, build: Builder): void {
  // 1. Outline turning the positive way in right-handed axes, with its face names.
  let ring = shape.footprint.map(flip);
  let names = [...shape.edge_faces];
  if (area2(ring) < 0) {
    ring = ring.reverse();
    names = names.map((_, i) => names[(2 * names.length - 2 - i) % names.length] as FaceName);
  }
  const top = shape.top && flipProfile(shape.top);
  const bottom = shape.bottom && flipProfile(shape.bottom);
  const topAt = (p: Vec2): number => (top ? Math.min(shape.z1, heightAt(top, p)) : shape.z1);
  const bottomAt = (p: Vec2): number =>
    bottom ? Math.max(shape.z0, heightAt(bottom, p)) : shape.z0;

  // 2. Openings, in lengths along the axis.
  const cuts = shape.axis === undefined ? [] : [...(shape.cuts ?? [])];
  const axis = shape.axis && { a: flip(shape.axis.a), b: flip(shape.axis.b) };
  const length = axis ? distance(axis.a, axis.b) : 1;
  const u: Vec2 = axis
    ? { x: (axis.b.x - axis.a.x) / length, y: (axis.b.y - axis.a.y) / length }
    : { x: 1, y: 0 };
  const along = (p: Vec2): number => (axis ? (p.x - axis.a.x) * u.x + (p.y - axis.a.y) * u.y : 0);
  const open = (s: number, z: number): Cut | undefined =>
    cuts.find((c) => s > c.s0 && s < c.s1 && z > c.z0 && z < c.z1);

  // 3. Every plane where something changes.
  const inset = shape.bevel?.size ?? 0;
  const base = shape.z0 + inset;
  const levels = unique(
    cuts.flatMap((c) => [c.z0, c.z1]).filter((z) => z > shape.z0 && z < shape.z1),
  );
  const planes: Plane[] = [];
  if (axis) {
    for (const s of unique(cuts.flatMap((c) => [c.s0, c.s1])))
      planes.push({ o: axis.a, n: u, c: s });
  }
  for (const [profile, limit] of [
    [top, shape.z1],
    [bottom, shape.z0],
  ] as const) {
    if (profile === undefined) continue;
    for (const c of profileBreaks(profile, [...levels, limit])) {
      planes.push({ o: profile.origin, n: profile.dir, c });
    }
  }

  // 4. Caps.
  const flat = triangulate(ring).map((t) => t.map((i) => at(ring[i] as Vec2, 0)) as unknown as Tri);
  for (const [a, b, c] of splitTriangles(flat, planes)) {
    build.add("top", [at(a, topAt(a)), at(b, topAt(b)), at(c, topAt(c))]);
  }
  const rings = bevelRings(shape, ring, names);
  const lowest = rings[0]?.ring ?? ring;
  // A door that reaches the floor has nothing under it: the underside comes in pieces.
  const doors = cuts.filter((c) => c.z0 <= shape.z0).sort((p, q) => p.s0 - q.s0);
  let start = -Infinity;
  const pieces: Vec2[][] = [];
  for (const door of [...doors, undefined]) {
    const end = door?.s0 ?? Infinity;
    if (end - start > 1e-2) pieces.push(slice(lowest, axis?.a ?? { x: 0, y: 0 }, u, start, end));
    start = Math.max(start, door?.s1 ?? start);
  }
  for (const piece of pieces) {
    const under = triangulate(piece).map(
      (t) => t.map((i) => at(piece[i] as Vec2, 0)) as unknown as Tri,
    );
    for (const [a, b, c] of splitTriangles(under, planes)) {
      build.add("bottom", [at(c, bottomAt(c)), at(b, bottomAt(b)), at(a, bottomAt(a))]);
    }
  }

  // 5. Worked lower edge: one strip per step.
  for (let k = 0; k + 1 < rings.length; k += 1) {
    const low = rings[k] as { ring: Vec2[]; z: number };
    const high = rings[k + 1] as { ring: Vec2[]; z: number };
    ring.forEach((_, i) => {
      const j = (i + 1) % ring.length;
      const [a, b] = [at(low.ring[i] as Vec2, low.z), at(low.ring[j] as Vec2, low.z)];
      const [c, d] = [at(high.ring[j] as Vec2, high.z), at(high.ring[i] as Vec2, high.z)];
      const strip: Tri[] = [
        [a, b, c],
        [a, c, d],
      ];
      for (const tri of splitTriangles(strip, planes)) build.add(names[i] as FaceName, tri);
    });
  }

  // 6. Vertical faces, as a grid of columns (planes) and rows (levels).
  const upright = (
    face: FaceName,
    from: Vec2,
    to: Vec2,
    z0: (p: Vec2) => number,
    z1: (p: Vec2) => number,
    keep: (s: number, z: number) => boolean,
    cut?: string,
  ): void => {
    const columns = splitSegment(from, to, planes);
    for (let i = 0; i + 1 < columns.length; i += 1) {
      const p = columns[i] as Vec2;
      const q = columns[i + 1] as Vec2;
      const s = along(centre([p, q]));
      const [p0, p1, q0, q1] = [z0(p), z1(p), z0(q), z1(q)];
      const rows = [-Infinity, ...levels, Infinity];
      for (let k = 0; k + 1 < rows.length; k += 1) {
        const lowP = clamp(rows[k] as number, p0, p1);
        const highP = clamp(rows[k + 1] as number, p0, p1);
        const lowQ = clamp(rows[k] as number, q0, q1);
        const highQ = clamp(rows[k + 1] as number, q0, q1);
        if (highP - lowP < 1e-3 && highQ - lowQ < 1e-3) continue;
        if (!keep(s, (lowP + highP + lowQ + highQ) / 4)) continue;
        build.quad(face, at(p, lowP), at(q, lowQ), at(q, highQ), at(p, highP), cut);
      }
    }
  };
  ring.forEach((from, i) => {
    const to = ring[(i + 1) % ring.length] as Vec2;
    const name = names[i] as FaceName;
    const pierced = name === "left" || name === "right";
    upright(
      name,
      from,
      to,
      (p) => (inset > 0 ? base : bottomAt(p)),
      topAt,
      (s, z) => !pierced || open(s, z) === undefined,
    );
  });

  // 7. Inside of each opening: two sides, the head and the sill. Where two openings touch there is
  //    no wall between them, and no face.
  if (axis === undefined) return;
  const half = (shape.axis?.thickness ?? 0) / 2;
  const normal: Vec2 = { x: -u.y, y: u.x };
  const point = (s: number, k: number): Vec2 => ({
    x: axis.a.x + u.x * s + normal.x * k,
    y: axis.a.y + u.y * s + normal.y * k,
  });
  for (const cut of cuts) {
    const flatZ = (z: number) => (): number => z;
    const solidAt = (s: number, z: number): boolean => open(s, z) === undefined;
    const within = (z: number): boolean => z > cut.z0 && z < cut.z1;
    upright(
      "reveal",
      point(cut.s0, -half),
      point(cut.s0, half),
      flatZ(Math.max(cut.z0, shape.z0)),
      flatZ(cut.z1),
      (_, z) => within(z) && solidAt(cut.s0 - 1e-3, z),
      cut.id,
    );
    upright(
      "reveal",
      point(cut.s1, half),
      point(cut.s1, -half),
      flatZ(Math.max(cut.z0, shape.z0)),
      flatZ(cut.z1),
      (_, z) => within(z) && solidAt(cut.s1 + 1e-3, z),
      cut.id,
    );
    // In stretches: where another opening starts or ends, the head or the sill may end too.
    const stops = unique(
      cuts.flatMap((c) => [c.s0, c.s1]).filter((s) => s >= cut.s0 && s <= cut.s1),
    );
    for (let i = 0; i + 1 < stops.length; i += 1) {
      const [s0, s1] = [stops[i] as number, stops[i + 1] as number];
      const slab: Tri[] = [
        [at(point(s0, -half), 0), at(point(s1, -half), 0), at(point(s1, half), 0)],
        [at(point(s0, -half), 0), at(point(s1, half), 0), at(point(s0, half), 0)],
      ];
      const middle = (s0 + s1) / 2;
      const head = solidAt(middle, cut.z1 + 1e-3);
      const sill = cut.z0 > shape.z0 && solidAt(middle, cut.z0 - 1e-3);
      for (const [p, q, r] of splitTriangles(slab, planes)) {
        if (head) build.add("reveal", [at(r, cut.z1), at(q, cut.z1), at(p, cut.z1)], cut.id);
        if (sill) build.add("reveal", [at(p, cut.z0), at(q, cut.z0), at(r, cut.z0)], cut.id);
      }
    }
  }
}

/** Part of an outline between two lengths along the axis. */
function slice(ring: readonly Vec2[], o: Vec2, n: Vec2, from: number, to: number): Vec2[] {
  let out = [...ring];
  for (const [c, sign] of [
    [from, 1],
    [to, -1],
  ] as const) {
    if (!Number.isFinite(c)) continue;
    const plane: Plane = { o, n, c };
    out = out.flatMap((p, i) => {
      const q = out[(i + 1) % out.length] as Vec2;
      const dp = side(plane, p) * sign;
      const dq = side(plane, q) * sign;
      const cut = (dp > 0 && dq < 0) || (dp < 0 && dq > 0);
      return [...(dp >= 0 ? [p] : []), ...(cut ? [crossing(at(p, 0), at(q, 0), plane)] : [])];
    });
  }
  return out;
}

const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n));

const unique = (values: readonly number[]): number[] =>
  [...values]
    .sort((a, b) => a - b)
    .filter((n, i, all) => i === 0 || n - (all[i - 1] as number) > 1e-2);

/** Where a height field bends, plus where it crosses one of the levels. */
function profileBreaks(profile: HeightProfile, levels: readonly number[]): number[] {
  const breaks = profile.points.map((p) => p.u);
  for (let i = 1; i < profile.points.length; i += 1) {
    const a = profile.points[i - 1] as { u: number; h: number };
    const b = profile.points[i] as { u: number; h: number };
    for (const z of levels) {
      if (a.h < z !== b.h < z && a.h !== b.h) {
        breaks.push(a.u + ((b.u - a.u) * (z - a.h)) / (b.h - a.h));
      }
    }
  }
  return unique(breaks);
}

function splitSegment(from: Vec2, to: Vec2, planes: readonly Plane[]): Vec2[] {
  const [p, q] = [at(from, 0), at(to, 0)];
  const inner: Vec2[] = [];
  for (const plane of planes) {
    const [dp, dq] = [side(plane, p), side(plane, q)];
    if ((dp > 0 && dq < 0) || (dp < 0 && dq > 0)) inner.push(crossing(p, q, plane));
  }
  inner.sort((a, b) => distance(from, a) - distance(from, b));
  const out: Vec2[] = [from];
  for (const x of inner) if (distance(out.at(-1) as Vec2, x) > NEAR) out.push(x);
  if (out.length > 1 && distance(out.at(-1) as Vec2, to) <= NEAR) out.pop();
  return [...out, to];
}

/** Outlines from the bottom up to where the worked edge ends. Empty without a bevel. */
function bevelRings(
  shape: PrismShape,
  ring: readonly Vec2[],
  names: readonly FaceName[],
): { ring: Vec2[]; z: number }[] {
  const { bevel } = shape;
  if (bevel === undefined || bevel.size <= 0) return [];
  const n = names.length;
  const reversed = area2(shape.footprint.map(flip)) < 0;
  const worked = new Set(bevel.edges.map((i) => (reversed ? (2 * n - 2 - i) % n : i)));
  const steps = bevel.kind === "chamfer" ? 1 : 6;
  return Array.from({ length: steps + 1 }, (_, k) => {
    const angle = (k / steps) * (Math.PI / 2);
    const inset =
      bevel.kind === "chamfer" ? bevel.size * (1 - k) : bevel.size * (1 - Math.sin(angle));
    const rise = bevel.kind === "chamfer" ? bevel.size * k : bevel.size * (1 - Math.cos(angle));
    return {
      ring: insetRing(ring, (i) => (worked.has(i) ? inset : 0)),
      z: shape.z0 + rise,
    };
  });
}

/** Moves each side of a positive outline inwards by its own distance. */
export function insetRing(ring: readonly Vec2[], by: (edge: number) => number): Vec2[] {
  const n = ring.length;
  const line = (i: number): { p: Vec2; d: Vec2 } => {
    const a = ring[i] as Vec2;
    const b = ring[(i + 1) % n] as Vec2;
    const len = distance(a, b) || 1;
    const d = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    const k = by(i);
    return { p: { x: a.x - d.y * k, y: a.y + d.x * k }, d };
  };
  return ring.map((p, i) => {
    const before = line((i - 1 + n) % n);
    const after = line(i);
    return by((i - 1 + n) % n) === 0 && by(i) === 0
      ? p
      : (meetLines(before.p, before.d, after.p, after.d) ?? after.p);
  });
}

function meshExtrusion(shape: ExtrusionShape, build: Builder): void {
  const from = at(flip(shape.from), shape.from.z);
  const to = at(flip(shape.to), shape.to.z);
  const len = distance(from, to) || 1;
  // To the right, looking along the path.
  const right: Vec2 = { x: (to.y - from.y) / len, y: -(to.x - from.x) / len };
  let section = shape.section.map((p) => ({ x: p.s, y: p.z }));
  if (area2(section) < 0) section = section.reverse();
  const place = (end: Vec3, p: Vec2): Vec3 => ({
    x: end.x + right.x * p.x,
    y: end.y + right.y * p.x,
    z: end.z + p.y,
  });
  // Seen from the start, `s` goes right and `z` up: that cap already faces back.
  for (const [i, j, k] of triangulate(section)) {
    const [a, b, c] = [section[i] as Vec2, section[j] as Vec2, section[k] as Vec2];
    build.add("start", [place(from, a), place(from, b), place(from, c)]);
    build.add("end", [place(to, c), place(to, b), place(to, a)]);
  }
  section.forEach((a, i) => {
    const b = section[(i + 1) % section.length] as Vec2;
    const flatSide = Math.abs(b.y - a.y) < 1e-6;
    const face: FaceName = flatSide
      ? b.x > a.x
        ? "bottom"
        : "top"
      : Math.abs(b.x - a.x) < 1e-6
        ? b.y > a.y
          ? "right"
          : "left"
        : "side";
    build.quad(face, place(from, a), place(to, a), place(to, b), place(from, b));
  });
}

/** Same as the Sculta exporter, so both give the same volume. */
const TUBE_SIDES = 96;

function meshTube(shape: TubeShape, build: Builder): void {
  const from = at(flip(shape.from), shape.from.z);
  const to = at(flip(shape.to), shape.to.z);
  const d = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
  const len = Math.hypot(d.x, d.y, d.z) || 1;
  const w = { x: d.x / len, y: d.y / len, z: d.z / len };
  const seed = Math.abs(w.z) > 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 0, z: 1 };
  const e1 = normalise(crossed(seed, w));
  const e2 = crossed(w, e1);
  const circle = (c: Vec3, r: number, i: number): Vec3 => {
    const a = (2 * Math.PI * (i % TUBE_SIDES)) / TUBE_SIDES;
    const [x, y] = [r * Math.cos(a), r * Math.sin(a)];
    return {
      x: c.x + e1.x * x + e2.x * y,
      y: c.y + e1.y * x + e2.y * y,
      z: c.z + e1.z * x + e2.z * y,
    };
  };
  for (let i = 0; i < TUBE_SIDES; i += 1) {
    const [a, b] = [circle(from, shape.r0, i), circle(from, shape.r0, i + 1)];
    const [c, e] = [circle(to, shape.r1, i), circle(to, shape.r1, i + 1)];
    build.quad("side", a, b, e, c);
    build.add("start", [from, b, a]);
    build.add("end", [to, c, e]);
  }
}

const crossed = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});

const normalise = (a: Vec3): Vec3 => {
  const n = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / n, y: a.y / n, z: a.z / n };
};
