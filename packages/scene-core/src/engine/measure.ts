import type {
  ExtrusionShape,
  HeightProfile,
  PrismShape,
  Solid,
  TubeShape,
  Vec2,
  Vec3,
} from "../types.ts";
import { TUBE_SIDES, at, bevelSteps, insetRing } from "./polygon.ts";

/**
 * Size of a solid worked out from its definition, without the engine, to check what the engine
 * gives back. Heights are flat or slope one way, so cutting the footprint where they change leaves
 * pieces that integrate exactly.
 */
export interface Measure {
  /** mm³ */
  readonly volume: number;
  readonly centroid: Vec3;
  readonly min: Vec3;
  readonly max: Vec3;
}

/** z = a·x + b·y + c */
interface Plane {
  readonly a: number;
  readonly b: number;
  readonly c: number;
}

const level = (c: number): Plane => ({ a: 0, b: 0, c });
const minus = (p: Plane, q: Plane): Plane => ({ a: p.a - q.a, b: p.b - q.b, c: p.c - q.c });
const height = (p: Plane, v: Vec2) => p.a * v.x + p.b * v.y + p.c;

class Tally {
  private readonly sum = [0, 0, 0, 0];
  private readonly low = [Infinity, Infinity, Infinity];
  private readonly high = [-Infinity, -Infinity, -Infinity];

  add(volume: number, x: number, y: number, z: number): void {
    for (const [i, v] of [volume, x, y, z].entries()) this.sum[i] = (this.sum[i] ?? 0) + v;
  }

  reach(...at: readonly number[]): void {
    for (const [i, v] of at.entries()) {
      this.low[i] = Math.min(this.low[i] ?? v, v);
      this.high[i] = Math.max(this.high[i] ?? v, v);
    }
  }

  result(): Measure {
    const [volume = 0, x = 0, y = 0, z = 0] = this.sum;
    const vec = ([a = 0, b = 0, c = 0]: readonly number[]): Vec3 => ({ x: a, y: b, z: c });
    return {
      volume,
      centroid: vec([x / volume, y / volume, z / volume]),
      min: vec(this.low),
      max: vec(this.high),
    };
  }
}

export function measure({ shape }: Solid): Measure {
  const tally = new Tally();
  for (const one of shape.kind === "group" ? shape.shapes : [shape]) {
    if (one.kind === "prism") prism(one, tally);
    else if (one.kind === "extrusion") extrusion(one, tally);
    else tube(one, tally);
  }
  return tally.result();
}

/** Part of a ring where `plane` is not negative. A concave ring may keep a side of no width. */
function clip(ring: readonly Vec2[], plane: Plane): Vec2[] {
  const out: Vec2[] = [];
  for (const [i, p] of ring.entries()) {
    const q = at(ring, i + 1);
    const [hp, hq] = [height(plane, p), height(plane, q)];
    if (hp >= 0) out.push(p);
    if (hp * hq < 0) {
      const t = hp / (hp - hq);
      out.push({ x: p.x + t * (q.x - p.x), y: p.y + t * (q.y - p.y) });
    }
  }
  return out;
}

/** Adds the integral of `f` (up to degree two) over a ring, times the sign of its winding. */
function overRing(ring: readonly Vec2[], f: (v: Vec2) => number[]): number[] {
  const total: number[] = [];
  const o = at(ring, 0);
  for (let i = 1; i < ring.length - 1; i++) {
    const [p, q] = [at(ring, i), at(ring, i + 1)];
    const area = ((p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x)) / 2;
    const mid = (u: Vec2, v: Vec2) => f({ x: (u.x + v.x) / 2, y: (u.y + v.y) / 2 });
    for (const values of [mid(o, p), mid(p, q), mid(q, o)]) {
      for (const [k, v] of values.entries()) total[k] = (total[k] ?? 0) + (area / 3) * v;
    }
  }
  return total;
}

/** Parts of the ring where each plane is the highest (`way` 1) or the lowest (-1) of them all. */
function winners(ring: readonly Vec2[], planes: readonly Plane[], way: 1 | -1) {
  return planes.flatMap((plane, i) => {
    let part = ring;
    for (const [j, other] of planes.entries()) {
      if (i === j) continue;
      const d = way === 1 ? minus(plane, other) : minus(other, plane);
      // Two equal planes: the first one stands for both.
      if (d.a === 0 && d.b === 0) part = d.c > 0 || (d.c === 0 && i < j) ? part : [];
      else part = clip(part, d);
    }
    return part.length < 3 ? [] : [{ plane, part }];
  });
}

/** Column over `ring` between the highest of `floors` and the lowest of `roofs`. */
function column(
  ring: readonly Vec2[],
  floors: readonly Plane[],
  roofs: readonly Plane[],
  tally: Tally,
): void {
  for (const { plane: floor, part } of winners(ring, floors, 1)) {
    for (const { plane: roof, part: both } of winners(part, roofs, -1)) {
      const r = clip(both, minus(roof, floor));
      if (r.length < 3) continue;
      const [area = 0, v = 0, x = 0, y = 0, z = 0] = overRing(r, (p) => {
        const [lo, hi] = [height(floor, p), height(roof, p)];
        return [1, hi - lo, p.x * (hi - lo), p.y * (hi - lo), (hi * hi - lo * lo) / 2];
      });
      const sign = Math.sign(area);
      if (v * sign < 1e-6) continue;
      tally.add(v * sign, x * sign, y * sign, z * sign);
      for (const p of r) {
        tally.reach(p.x, p.y, height(floor, p));
        tally.reach(p.x, p.y, height(roof, p));
      }
    }
  }
}

/** A profile as strips across the plan, each with one plane. */
function strips(profile: HeightProfile): { from?: Plane; to?: Plane; plane: Plane }[] {
  const length = Math.hypot(profile.dir.x, profile.dir.y);
  const [dx, dy] = [profile.dir.x / length, profile.dir.y / length];
  const u = { a: dx, b: dy, c: -(profile.origin.x * dx + profile.origin.y * dy) };
  const { points } = profile;
  const [first, last] = [at(points, 0), at(points, -1)];
  const after = (v: number) => minus(u, level(v));
  const before = (v: number) => minus(level(v), u);
  return [
    { to: before(first.u), plane: level(first.h) },
    ...points.slice(1).flatMap((q, i) => {
      const p = at(points, i);
      if (q.u - p.u < 1e-9) return [];
      const k = (q.h - p.h) / (q.u - p.u);
      const plane = { a: u.a * k, b: u.b * k, c: (u.c - p.u) * k + p.h };
      return [{ from: after(p.u), to: before(q.u), plane }];
    }),
    { from: after(last.u), plane: level(last.h) },
  ];
}

const within = (ring: readonly Vec2[], strip: { from?: Plane; to?: Plane }): readonly Vec2[] => {
  const r = strip.from ? clip(ring, strip.from) : ring;
  return strip.to ? clip(r, strip.to) : r;
};

function prism(shape: PrismShape, tally: Tally): void {
  const { footprint, z0, z1, bevel } = shape;
  const worked = bevel && bevel.size > 0 && bevel.edges.length > 0 ? bevel : undefined;
  const base = worked ? z0 + worked.size : z0;
  const tops = shape.top ? strips(shape.top) : [{ plane: level(z1) }];
  const bottoms = shape.bottom ? strips(shape.bottom) : [{ plane: level(base) }];
  for (const top of tops) {
    for (const bottom of bottoms) {
      const ring = within(within(footprint, top), bottom);
      if (ring.length < 3) continue;
      for (const { part, gaps } of byOpening(shape, ring)) {
        // What is left between one opening and the next, from the floor up.
        const under = [bottom.plane, level(base)];
        let floor = under;
        for (const [from, to] of gaps) {
          column(part, floor, [top.plane, level(z1), level(from)], tally);
          floor = [...under, level(to)];
        }
        column(part, floor, [top.plane, level(z1)], tally);
      }
    }
  }
  if (worked) bevelled(footprint, worked, z0, tally);
}

/** Cuts the ring along the wall where openings start and end; each part keeps its joined gaps. */
function byOpening(
  shape: PrismShape,
  ring: readonly Vec2[],
): { part: readonly Vec2[]; gaps: [number, number][] }[] {
  const cuts = (shape.cuts ?? []).filter((c) => c.s1 > c.s0 && c.z1 > c.z0);
  if (!shape.axis || cuts.length === 0) return [{ part: ring, gaps: [] }];
  const { a, b } = shape.axis;
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const [dx, dy] = [(b.x - a.x) / length, (b.y - a.y) / length];
  const s = { a: dx, b: dy, c: -(a.x * dx + a.y * dy) };
  const marks = [...new Set(cuts.flatMap((c) => [c.s0, c.s1]))].sort((p, q) => p - q);
  const edges = [-Infinity, ...marks, Infinity];
  return edges.slice(1).flatMap((to, i) => {
    const from = at(edges, i);
    let part = ring;
    if (from !== -Infinity) part = clip(part, minus(s, level(from)));
    if (to !== Infinity) part = clip(part, minus(level(to), s));
    if (part.length < 3) return [];
    const gaps: [number, number][] = [];
    for (const c of cuts.filter((k) => k.s0 <= from && k.s1 >= to).sort((p, q) => p.z0 - q.z0)) {
      const last = gaps.at(-1);
      if (last && c.z0 <= last[1]) last[1] = Math.max(last[1], c.z1);
      else gaps.push([c.z0, c.z1]);
    }
    return [{ part, gaps }];
  });
}

/** Lower part of a worked edge: the ring shrinks in a straight line within each step. */
function bevelled(
  footprint: readonly Vec2[],
  bevel: NonNullable<PrismShape["bevel"]>,
  z0: number,
  tally: Tally,
): void {
  const ring = footprint.filter((p, i) => {
    const q = at(footprint, i + 1);
    return Math.hypot(q.x - p.x, q.y - p.y) > 1e-6;
  });
  const flags = footprint
    .map((p, i) => ({ p, worked: bevel.edges.includes(i) }))
    .filter(({ p }) => ring.includes(p))
    .map((s) => s.worked);
  const slice = (inset: number, z: number): number[] => {
    const r = insetRing(ring, flags, inset) ?? ring;
    const [area = 0, x = 0, y = 0] = overRing(r, (p) => [1, p.x, p.y]);
    for (const p of r) tally.reach(p.x, p.y, z);
    const sign = Math.sign(area);
    return [area * sign, x * sign, y * sign, area * sign * z];
  };
  const steps = bevelSteps(bevel.size, bevel.kind);
  for (const [i, b] of steps.entries()) {
    const a = steps[i - 1];
    if (!a) continue;
    const low = slice(a.inset, z0 + a.h);
    const mid = slice((a.inset + b.inset) / 2, z0 + (a.h + b.h) / 2);
    const top = slice(b.inset, z0 + b.h);
    const [v = 0, x = 0, y = 0, z = 0] = low.map(
      (value, k) => ((b.h - a.h) / 6) * (value + 4 * (mid[k] ?? 0) + (top[k] ?? 0)),
    );
    tally.add(v, x, y, z);
  }
}

function extrusion({ section, from, to }: ExtrusionShape, tally: Tally): void {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const [dx, dy] = [(to.x - from.x) / length, (to.y - from.y) / length];
  const ring = section.map((p) => ({ x: p.s, y: p.z }));
  const [area = 0, s = 0, z = 0] = overRing(ring, (p) => [1, p.x, p.y]);
  const volume = Math.abs(area) * length;
  const [cs, cz] = [s / area, z / area];
  tally.add(
    volume,
    volume * ((from.x + to.x) / 2 - dy * cs),
    volume * ((from.y + to.y) / 2 + dx * cs),
    volume * ((from.z + to.z) / 2 + cz),
  );
  for (const end of [from, to]) {
    for (const p of section) tally.reach(end.x - dy * p.s, end.y + dx * p.s, end.z + p.z);
  }
}

function tube({ from, to, r0, r1 }: TubeShape, tally: Tally): void {
  const axis = [to.x - from.x, to.y - from.y, to.z - from.z];
  const length = Math.hypot(...axis);
  const squares = r0 * r0 + r0 * r1 + r1 * r1;
  const turn = (2 * Math.PI) / TUBE_SIDES;
  const volume = ((TUBE_SIDES * Math.sin(turn)) / 2) * (length / 3) * squares;
  const t = (r0 * r0 + 2 * r0 * r1 + 3 * r1 * r1) / (4 * squares);
  const place = (k: number) => [
    from.x + (axis[0] ?? 0) * k,
    from.y + (axis[1] ?? 0) * k,
    from.z + (axis[2] ?? 0) * k,
  ];
  const [x = 0, y = 0, z = 0] = place(t);
  tally.add(volume, volume * x, volume * y, volume * z);
  for (const [k, r] of [
    [0, r0],
    [1, r1],
  ] as const) {
    const side = axis.map((d) => r * Math.sqrt(Math.max(0, 1 - (d / length) ** 2)));
    tally.reach(...place(k).map((v, i) => v - (side[i] ?? 0)));
    tally.reach(...place(k).map((v, i) => v + (side[i] ?? 0)));
  }
}
