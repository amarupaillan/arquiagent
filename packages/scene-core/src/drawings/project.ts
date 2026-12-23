import { meshSolid } from "../mesh.ts";
import type { Solid, Vec2, Vec3 } from "../types.ts";
import { type CutArea, type Line, roleOf } from "./types.ts";

/**
 * Straight look at the model, without perspective. All in plan axes. `right` and `up` are the axes of the
 * paper and `forward` is where one looks; what is behind `origin` is not seen, and what the plane goes
 * through is cut.
 */
export interface Eye {
  readonly origin: Vec3;
  readonly right: Vec3;
  readonly up: Vec3;
  readonly forward: Vec3;
  /** Only this stretch along `right`. */
  readonly from?: number;
  readonly to?: number;
  /** How much further than `origin` some things are cut (mm). What is nearer than that is not seen. */
  readonly further?: (solid: Solid) => number;
}

export interface Seen {
  /** Masonry only. Other things that are cut give heavy lines. */
  readonly cuts: CutArea[];
  /** Everything the plane goes through. */
  readonly crossed: ReadonlySet<string>;
  readonly lines: Line[];
  /** What is in front at a point of the paper. */
  readonly at: (p: Vec2) => string | undefined;
}

/** `y` is already down: the paper, not the height. `d` is how far. */
interface P {
  readonly x: number;
  readonly y: number;
  readonly d: number;
}
type Tri = readonly [P, P, P];
interface Face {
  readonly tri: Tri;
  readonly entity: string;
}
interface Edge extends Line {
  readonly da: number;
  readonly db: number;
}
type Range = [number, number];

/** Two faces that turn less than this are the same curved surface: no line between them. */
const CREASE = Math.cos((35 * Math.PI) / 180);
/** Closer than this, one thing touches the other and does not hide it (mm). */
const TOUCH = 0.5;
/** Shorter than this is rounding, not a line (mm). */
const SPECK = 0.5;

/** Horizontal look towards `forward`, standing at `origin`. Right hand is where it is for the person. */
export function levelEye(origin: Vec2, forward: Vec2): Eye {
  return {
    origin: { ...origin, z: 0 },
    right: { x: -forward.y || 0, y: forward.x || 0, z: 0 },
    up: { x: 0, y: 0, z: 1 },
    forward: { ...forward, z: 0 },
  };
}

const dot = (p: Vec3, q: Vec3): number => p.x * q.x + p.y * q.y + p.z * q.z;

export function look(solids: readonly Solid[], eye: Eye): Seen {
  const faces: Face[] = [];
  const edges: Edge[] = [];
  const cuts: CutArea[] = [];
  for (const solid of solids) {
    const seen = lookAt(solid, eye);
    for (const tri of seen.faces) faces.push({ tri, entity: solid.entity });
    edges.push(...seen.edges);
    if (seen.rings.length === 0) continue;
    const role = roleOf(solid.entity_type);
    cuts.push({
      entity: solid.entity,
      role,
      state: solid.state,
      rings: seen.rings,
    });
  }
  const [from, to] = [eye.from ?? -Infinity, eye.to ?? Infinity];
  const shown = cuts.flatMap((cut) => {
    const rings = cut.rings
      .map((ring) => clipRing(clipRing(ring, 1, from), -1, -to))
      .filter((ring) => ring.length > 2);
    return rings.length === 0 ? [] : [{ ...cut, rings }];
  });

  const front = new Index(faces);
  const masks = shown.map((cut) => ({ cut, box: boxOf(cut.rings.flat()) }));
  const lines = edges.flatMap((edge) => {
    const run = within(edge, from, to);
    if (run === undefined) return [];
    const hidden: Range[] = [];
    for (const { tri } of front.near(edge.a, edge.b, Math.max(edge.da, edge.db))) {
      const gone = behind(edge, tri);
      if (gone === undefined) continue;
      // Behind a single face all along: nothing else can bring it back.
      if (gone[0] <= run[0] && gone[1] >= run[1]) return [];
      hidden.push(gone);
    }
    for (const { cut, box } of masks) {
      if (apart(edge, box)) continue;
      hidden.push(...insideRings(edge, cut.rings));
    }
    const length = Math.hypot(edge.b.x - edge.a.x, edge.b.y - edge.a.y);
    return left(run, hidden)
      .filter(([s, t]) => (t - s) * length > SPECK)
      .map(([s, t]): Line => ({
        entity: edge.entity,
        role: edge.role,
        a: pointAt(edge, s),
        b: pointAt(edge, t),
      }));
  });

  const solid = shown.filter((cut) => cut.role === "wall" || cut.role === "soffit");
  const outlines = shown
    .filter((cut) => !solid.includes(cut))
    .flatMap(({ entity, role, rings }) =>
      rings.flatMap((ring) =>
        ring.map((a, i): Line => {
          const b = ring[(i + 1) % ring.length] as Vec2;
          return { entity, role, a, b, heavy: true };
        }),
      ),
    );
  return {
    cuts: solid,
    crossed: new Set(shown.map((cut) => cut.entity)),
    lines: [...outlines, ...joined(lines)],
    at: (p) => {
      const cut = masks.find(({ cut }) => insideRings({ a: p, b: p }, cut.rings).length > 0);
      if (cut) return cut.cut.entity;
      let best: { entity: string; d: number } | undefined;
      for (const { tri, entity } of front.near(p, p)) {
        const d = depthAt(tri, p);
        if (d !== undefined && (best === undefined || d < best.d)) best = { entity, d };
      }
      return best?.entity;
    },
  };
}

/** Faces that look back at the person, edges worth a line, and the rings where the plane goes through. */
function lookAt(solid: Solid, eye: Eye): { faces: Tri[]; edges: Edge[]; rings: Vec2[][] } {
  const { positions, indices } = meshSolid(solid);
  const points: P[] = [];
  let [near, far] = [Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    const v = {
      x: (positions[i] as number) - eye.origin.x,
      y: (positions[i + 1] as number) - eye.origin.y,
      z: (positions[i + 2] as number) - eye.origin.z,
    };
    const d = dot(v, eye.forward);
    points.push({ x: dot(v, eye.right), y: -dot(v, eye.up), d });
    near = Math.min(near, d);
    far = Math.max(far, d);
  }
  const skip = eye.further?.(solid) ?? 0;
  if (skip > 0) {
    [near, far] = [near - skip, far - skip];
    points.forEach((p, i) => (points[i] = { ...p, d: p.d - skip }));
  }
  if (far <= TOUCH) return { faces: [], edges: [], rings: [] };
  // What only touches the plane is whole, on one side of it.
  const crossed = near < -TOUCH;
  const kept = (p: P): boolean => !crossed || p.d >= 0;

  const faces: Tri[] = [];
  const sides = new Map<string, { a: number; b: number; normals: Vec3[] }>();
  const links = new Map<string, { at: Vec2; next: string[] }>();
  for (let t = 0; t < indices.length; t += 3) {
    const ids = [indices[t], indices[t + 1], indices[t + 2]] as [number, number, number];
    const tri = ids.map((i) => points[i]) as unknown as Tri;
    const normal = normalOf(tri);
    if (normal === undefined) continue;
    ids.forEach((a, k) => {
      const b = ids[(k + 1) % 3] as number;
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      const side = sides.get(key);
      if (side) side.normals.push(normal);
      else sides.set(key, { a, b, normals: [normal] });
    });
    const inside = tri.filter(kept).length;
    if (normal.z < -1e-6 && inside > 0) {
      const polygon = inside === 3 ? tri : clipNear(tri);
      for (let i = 1; i + 1 < polygon.length; i += 1) {
        faces.push([polygon[0], polygon[i], polygon[i + 1]] as unknown as Tri);
      }
    }
    if (inside === 0 || inside === 3) continue;
    const ends = ids.flatMap((a, k) => {
      const b = ids[(k + 1) % 3] as number;
      const [p, q] = [points[a], points[b]] as [P, P];
      if (kept(p) === kept(q)) return [];
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      if (!links.has(key)) links.set(key, { at: crossing(p, q), next: [] });
      return [key];
    });
    const [e, f] = ends as [string, string];
    links.get(e)?.next.push(f);
    links.get(f)?.next.push(e);
  }

  const role = roleOf(solid.entity_type);
  const edges: Edge[] = [];
  for (const { a, b, normals } of sides.values()) {
    const [n, m] = normals as [Vec3, Vec3 | undefined];
    if (normals.every((v) => v.z >= -1e-6)) continue;
    const outline = m === undefined || normals.some((v) => v.z > -1e-6);
    if (!outline && dot(n, m) > CREASE) continue;
    let [p, q] = [points[a], points[b]] as [P, P];
    if (!kept(p) && !kept(q)) continue;
    if (!kept(p)) p = { ...crossing(p, q), d: 0 };
    else if (!kept(q)) q = { ...crossing(p, q), d: 0 };
    if (Math.hypot(p.x - q.x, p.y - q.y) < SPECK) continue;
    edges.push({
      entity: solid.entity,
      role,
      a: { x: p.x, y: p.y },
      b: { x: q.x, y: q.y },
      da: p.d,
      db: q.d,
    });
  }
  return {
    faces:
      skip > 0
        ? faces.map((tri) => tri.map((p) => ({ ...p, d: p.d + skip })) as unknown as Tri)
        : faces,
    edges: skip > 0 ? edges.map((e) => ({ ...e, da: e.da + skip, db: e.db + skip })) : edges,
    rings: ringsOf(links),
  };
}

/**
 * Unit normal in paper axes (x right, y down, depth): negative `z` looks at the person. The mesh faces out
 * in right-handed axes, and paper axes are the plan ones turned, which are left-handed: hence the order.
 */
function normalOf([a, b, c]: Tri): Vec3 | undefined {
  const [ux, uy, uz] = [b.x - a.x, b.y - a.y, b.d - a.d];
  const [vx, vy, vz] = [c.x - a.x, c.y - a.y, c.d - a.d];
  const n = { x: uy * vz - uz * vy, y: uz * vx - ux * vz, z: ux * vy - uy * vx };
  const size = Math.hypot(n.x, n.y, n.z);
  return size < 1e-9 ? undefined : { x: n.x / size, y: n.y / size, z: n.z / size };
}

const crossing = (p: P, q: P): Vec2 => {
  const t = p.d / (p.d - q.d);
  return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
};

function clipNear(tri: Tri): P[] {
  return tri.flatMap((p, k) => {
    const q = tri[(k + 1) % 3] as P;
    const own = p.d >= 0 ? [p] : [];
    return p.d >= 0 === q.d >= 0 ? own : [...own, { ...crossing(p, q), d: 0 }];
  });
}

/** Follows the crossings from triangle to triangle until each ring closes. */
function ringsOf(links: Map<string, { at: Vec2; next: string[] }>): Vec2[][] {
  const pending = new Set(links.keys());
  const rings: Vec2[][] = [];
  for (const start of links.keys()) {
    if (!pending.has(start)) continue;
    const ring: Vec2[] = [];
    for (let key: string | undefined = start; key !== undefined;) {
      pending.delete(key);
      const link: { at: Vec2; next: string[] } | undefined = links.get(key);
      if (link === undefined) break;
      ring.push(link.at);
      key = link.next.find((other) => pending.has(other));
    }
    const clean = withoutMiddles(ring);
    if (clean.length > 2) rings.push(clean);
  }
  return rings;
}

/** Drops the points in the middle of a straight run. */
function withoutMiddles(ring: readonly Vec2[]): Vec2[] {
  const apart = ring.filter((p, i) => {
    const q = ring[(i + 1) % ring.length] as Vec2;
    return Math.hypot(p.x - q.x, p.y - q.y) > 1e-3;
  });
  return apart.filter((p, i) => {
    const [o, q] = [apart.at(i - 1), apart[(i + 1) % apart.length]] as [Vec2, Vec2];
    const turn = (p.x - o.x) * (q.y - p.y) - (p.y - o.y) * (q.x - p.x);
    return (
      Math.abs(turn) > 1e-6 * Math.hypot(p.x - o.x, p.y - o.y) * Math.hypot(q.x - p.x, q.y - p.y)
    );
  });
}

/** Keeps the part of a ring where `side * x >= limit`. */
function clipRing(ring: readonly Vec2[], side: 1 | -1, limit: number): Vec2[] {
  if (!Number.isFinite(limit)) return [...ring];
  const over = (p: Vec2): number => side * p.x - limit;
  return ring.flatMap((p, i) => {
    const q = ring[(i + 1) % ring.length] as Vec2;
    const [h, k] = [over(p), over(q)];
    const own = h >= 0 ? [p] : [];
    if (h >= 0 === k >= 0) return own;
    const t = h / (h - k);
    return [...own, { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }];
  });
}

type Segment = Pick<Line, "a" | "b">;

const pointAt = ({ a, b }: Segment, t: number): Vec2 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

function within({ a, b }: Segment, from: number, to: number): Range | undefined {
  const dx = b.x - a.x;
  if (Math.abs(dx) < 1e-9) return a.x < from || a.x > to ? undefined : [0, 1];
  const [s, t] = [(from - a.x) / dx, (to - a.x) / dx];
  const run: Range = [Math.max(0, Math.min(s, t)), Math.min(1, Math.max(s, t))];
  return run[1] > run[0] ? run : undefined;
}

/** Part of an edge that a face hides, as a stretch from 0 to 1. */
function behind(edge: Edge, tri: Tri): Range | undefined {
  const [a, b, c] = tri;
  const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  if (Math.abs(area) < 1e-6) return undefined;
  const sign = Math.sign(area);
  let [from, to] = [0, 1];
  /** Keeps where the value, that goes in a straight line from `h` to `k`, is not negative. */
  const keep = (h: number, k: number): boolean => {
    if (h < 0 && k < 0) return false;
    if (h < 0) from = Math.max(from, h / (h - k));
    else if (k < 0) to = Math.min(to, h / (h - k));
    return from <= to;
  };
  for (let i = 0; i < 3; i += 1) {
    const [p, q] = [tri[i], tri[(i + 1) % 3]] as [P, P];
    const size = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    // A hair more than the face, so that two of them that touch leave no slit.
    const over = (v: Vec2): number =>
      (sign * ((q.x - p.x) * (v.y - p.y) - (q.y - p.y) * (v.x - p.x))) / size + 1e-3;
    if (!keep(over(edge.a), over(edge.b))) return undefined;
  }
  const depth = (v: Vec2): number => {
    const s = ((b.x - v.x) * (c.y - v.y) - (b.y - v.y) * (c.x - v.x)) / area;
    const t = ((c.x - v.x) * (a.y - v.y) - (c.y - v.y) * (a.x - v.x)) / area;
    return s * a.d + t * b.d + (1 - s - t) * c.d;
  };
  if (!keep(edge.da - depth(edge.a) - TOUCH, edge.db - depth(edge.b) - TOUCH)) return undefined;
  return [from, to];
}

function depthAt([a, b, c]: Tri, v: Vec2): number | undefined {
  const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  if (Math.abs(area) < 1e-6) return undefined;
  const s = ((b.x - v.x) * (c.y - v.y) - (b.y - v.y) * (c.x - v.x)) / area;
  const t = ((c.x - v.x) * (a.y - v.y) - (c.y - v.y) * (a.x - v.x)) / area;
  const r = 1 - s - t;
  return s < 0 || t < 0 || r < 0 ? undefined : s * a.d + t * b.d + r * c.d;
}

/** Parts of a segment inside a cut area. A segment with no length asks about one point. */
function insideRings(line: Segment, rings: readonly (readonly Vec2[])[]): Range[] {
  const { a, b } = line;
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const stops = [0, 1];
  for (const ring of rings) {
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length] as Vec2;
      const [ex, ey] = [q.x - p.x, q.y - p.y];
      const det = dx * ey - dy * ex;
      if (Math.abs(det) < 1e-9) return;
      const t = ((p.x - a.x) * ey - (p.y - a.y) * ex) / det;
      if (t > 0 && t < 1) stops.push(t);
    });
  }
  stops.sort((s, t) => s - t);
  return stops.slice(1).flatMap((to, i): Range[] => {
    const from = stops[i] as number;
    return insideOrOn(pointAt(line, (from + to) / 2), rings) ? [[from, to]] : [];
  });
}

/** The border counts: it is drawn with the cut. */
function insideOrOn(v: Vec2, rings: readonly (readonly Vec2[])[]): boolean {
  let odd = false;
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i += 1) {
      const [p, q] = [ring[i], ring[(i + 1) % ring.length]] as [Vec2, Vec2];
      const [ex, ey] = [q.x - p.x, q.y - p.y];
      const size = ex * ex + ey * ey;
      if (size === 0) continue;
      const t = Math.max(0, Math.min(1, ((v.x - p.x) * ex + (v.y - p.y) * ey) / size));
      if (Math.hypot(v.x - p.x - ex * t, v.y - p.y - ey * t) < 0.05) return true;
      if (p.y > v.y !== q.y > v.y && v.x < p.x + (ex * (v.y - p.y)) / ey) odd = !odd;
    }
  }
  return odd;
}

/** What is left of a stretch after taking the hidden ones out. */
function left([from, to]: Range, hidden: Range[]): Range[] {
  hidden.sort((p, q) => p[0] - q[0]);
  const out: Range[] = [];
  let at = from;
  for (const [s, t] of hidden) {
    if (s > at) out.push([at, Math.min(s, to)]);
    at = Math.max(at, t);
    if (at >= to) return out;
  }
  out.push([at, to]);
  return out;
}

/** Lines one over the other, or one after the other, become one. */
function joined(lines: readonly Line[]): Line[] {
  const groups = new Map<string, { line: Line; dir: Vec2; runs: Range[] }>();
  for (const line of lines) {
    const length = Math.hypot(line.b.x - line.a.x, line.b.y - line.a.y);
    let dir = { x: (line.b.x - line.a.x) / length, y: (line.b.y - line.a.y) / length };
    if (dir.x < -1e-6 || (Math.abs(dir.x) <= 1e-6 && dir.y < 0)) dir = { x: -dir.x, y: -dir.y };
    const off = line.a.x * dir.y - line.a.y * dir.x;
    const turn = Math.round(Math.atan2(dir.y, dir.x) * 1e4);
    const key = `${line.entity}|${line.role}|${turn}|${Math.round(off * 5)}`;
    const along = (p: Vec2): number => p.x * dir.x + p.y * dir.y;
    const [s, t] = [along(line.a), along(line.b)];
    const group = groups.get(key) ?? { line, dir, runs: [] };
    group.runs.push([Math.min(s, t), Math.max(s, t)]);
    groups.set(key, group);
  }
  return [...groups.values()].flatMap(({ line, dir, runs }) => {
    runs.sort((p, q) => p[0] - q[0]);
    const whole: Range[] = [];
    for (const run of runs) {
      const last = whole.at(-1);
      if (last && run[0] <= last[1] + 0.2) last[1] = Math.max(last[1], run[1]);
      else whole.push([...run]);
    }
    const start = line.a.x * dir.x + line.a.y * dir.y;
    const at = (s: number): Vec2 => ({
      x: line.a.x + dir.x * (s - start),
      y: line.a.y + dir.y * (s - start),
    });
    return whole.map(([s, t]) => ({ ...line, a: at(s), b: at(t) }));
  });
}

interface Box {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}
function boxOf(points: readonly Vec2[]): Box {
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const p of points) {
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
    y0 = Math.min(y0, p.y);
    y1 = Math.max(y1, p.y);
  }
  return { x0, x1, y0, y1 };
}
const apart = ({ a, b }: Segment, box: Box): boolean =>
  Math.max(a.x, b.x) < box.x0 ||
  Math.min(a.x, b.x) > box.x1 ||
  Math.max(a.y, b.y) < box.y0 ||
  Math.min(a.y, b.y) > box.y1;

/** Faces by where they are on the paper, so that each line is only compared with the ones around it. */
class Index {
  private readonly cells = new Map<number, number[]>();
  private readonly boxes: Box[];
  private readonly faces: readonly Face[];
  private readonly step: number;
  private readonly origin: Vec2;
  private readonly wide: number;
  /** Last search that found each face: a face is in many cells and is wanted once. */
  private readonly asked: Uint32Array;
  private search = 0;

  /** Closest point of each face. They go in this order, so that a search can stop early. */
  private readonly depths: number[];

  constructor(unsorted: readonly Face[]) {
    const nearest = ({ tri }: Face): number => Math.min(tri[0].d, tri[1].d, tri[2].d);
    const faces = [...unsorted].sort((f, g) => nearest(f) - nearest(g));
    this.faces = faces;
    this.depths = faces.map(nearest);
    this.boxes = faces.map((f) => boxOf(f.tri));
    this.asked = new Uint32Array(faces.length);
    const all = this.boxes.length === 0 ? { x0: 0, x1: 1, y0: 0, y1: 1 } : around(this.boxes);
    this.origin = { x: all.x0, y: all.y0 };
    this.step = Math.max(all.x1 - all.x0, all.y1 - all.y0, 1) / 60;
    this.wide = Math.ceil((all.x1 - all.x0) / this.step) + 3;
    this.boxes.forEach((box, i) => {
      for (const cell of this.cellsOf(box)) {
        const list = this.cells.get(cell);
        if (list) list.push(i);
        else this.cells.set(cell, [i]);
      }
    });
  }

  /** Faces around a segment. With `depth`, only the ones that start before it. */
  near(a: Vec2, b: Vec2, depth = Infinity): Face[] {
    const box = boxOf([a, b]);
    const found: Face[] = [];
    this.search += 1;
    for (const cell of this.cellsOf(box)) {
      for (const i of this.cells.get(cell) ?? []) {
        if ((this.depths[i] as number) > depth) break;
        if (this.asked[i] === this.search) continue;
        this.asked[i] = this.search;
        const own = this.boxes[i] as Box;
        if (box.x1 < own.x0 || box.x0 > own.x1 || box.y1 < own.y0 || box.y0 > own.y1) continue;
        found.push(this.faces[i] as Face);
      }
    }
    return found;
  }

  private cellsOf(box: Box): number[] {
    const col = (x: number): number =>
      Math.max(-1, Math.min(this.wide - 2, Math.floor((x - this.origin.x) / this.step)));
    const row = (y: number): number =>
      Math.max(-1, Math.min(61, Math.floor((y - this.origin.y) / this.step)));
    const out: number[] = [];
    for (let r = row(box.y0); r <= row(box.y1); r += 1) {
      for (let c = col(box.x0); c <= col(box.x1); c += 1) out.push((r + 1) * this.wide + c + 1);
    }
    return out;
  }
}

function around(boxes: readonly Box[]): Box {
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const b of boxes) {
    x0 = Math.min(x0, b.x0);
    x1 = Math.max(x1, b.x1);
    y0 = Math.min(y0, b.y0);
    y1 = Math.max(y1, b.y1);
  }
  return { x0, x1, y0, y1 };
}
