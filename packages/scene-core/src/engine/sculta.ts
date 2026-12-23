import type {
  Cut,
  ExtrusionShape,
  HeightProfile,
  PrismShape,
  SimpleShape,
  Solid,
  TubeShape,
  Vec2,
} from "../types.ts";
import { EngineError, UnsupportedSolid, show } from "./errors.ts";
import { TUBE_SIDES, at, bevelSteps, insetRing, isSimple, signedArea } from "./polygon.ts";

/**
 * Solids to a Sculta script. The only text that reaches the script is ours: part names are p0, p1…
 * and everything else goes through `num`. Sculta's axes are (x, -y, z) mm.
 */
export interface ScultaScript {
  readonly script: string;
  /** Part name in the script to solid id. */
  readonly names: ReadonlyMap<string, string>;
}

/** How far a cutting tool goes past the piece, so that their faces never share a plane. */
const PAD = 50;
/** Closer than this is the same place. */
const EPS = 0.01;
const LIMIT = 10_000_000;

export function toSculta(solids: readonly Solid[]): ScultaScript {
  const names = new Map<string, string>();
  const seen = new Set<string>();
  const lines = ['units("mm")'];
  for (const [i, solid] of solids.entries()) {
    if (seen.has(solid.id)) {
      throw new EngineError(`La pieza ${show(solid.id)} viene repetida.`, [solid.id]);
    }
    seen.add(solid.id);
    names.set(`p${i}`, solid.id);
    lines.push(`p${i} = ${expression(solid)}`);
  }
  return { script: `${lines.join("\n")}\n`, names };
}

function expression({ id, shape }: Solid): string {
  if (!allFinite(shape)) {
    throw new EngineError(`La pieza ${show(id)} trae una medida que no es un número válido.`, [id]);
  }
  try {
    if (shape.kind !== "group") return simple(shape);
    if (shape.shapes.length === 0) throw new Unsupported("no tiene partes");
    return `union([${shape.shapes.map(simple).join(", ")}])`;
  } catch (error) {
    if (error instanceof Unsupported) {
      throw new UnsupportedSolid(`La pieza ${show(id)} no se puede construir: ${error.message}.`, [
        id,
      ]);
    }
    throw error;
  }
}

function simple(shape: SimpleShape): string {
  switch (shape.kind) {
    case "prism":
      return prism(shape);
    case "extrusion":
      return extrusion(shape);
    case "tube":
      return tube(shape);
  }
}

class Unsupported extends Error {}

const TEXT_KEYS = new Set(["kind", "id", "edge_faces"]);

function allFinite(value: unknown): boolean {
  if (typeof value === "number") return Number.isFinite(value) && Math.abs(value) <= LIMIT;
  if (Array.isArray(value)) return value.every(allFinite);
  if (value === null || typeof value !== "object") return value === undefined;
  return Object.entries(value).every(([key, v]) => TEXT_KEYS.has(key) || allFinite(v));
}

function num(value: number): string {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new Unsupported("medida inválida");
  const text = value.toFixed(9).replace(/\.?0+$/, "");
  return text === "-0" ? "0" : text;
}

const ring = (points: readonly Vec2[]): string =>
  `[${points.map((p) => `(${num(p.x)}, ${num(p.y)})`).join(", ")}]`;

const ccw = (points: readonly Vec2[]): readonly Vec2[] =>
  signedArea(points) < 0 ? [...points].reverse() : points;

const extrude = (outer: readonly Vec2[], z0: number, z1: number, holes: readonly Vec2[][] = []) =>
  `extrude2d(${ring(ccw(outer))}, ${num(z0)}, ${num(z1)}${
    holes.length > 0 ? `, holes=[${holes.map(ring).join(", ")}]` : ""
  })`;

const flip = (p: Vec2): Vec2 => ({ x: p.x, y: -p.y });

function unit(v: Vec2): Vec2 {
  const length = Math.hypot(v.x, v.y);
  if (length < 1e-9) throw new Unsupported("tiene un largo o una dirección en cero");
  return { x: v.x / length, y: v.y / length };
}

/** Upright plane in Sculta axes: `u` runs along `dir`, `v` to the left of it. */
interface Frame {
  readonly origin: Vec2;
  readonly dir: Vec2;
}

function span(frame: Frame, points: readonly Vec2[]) {
  const u = points.map(
    (p) => (p.x - frame.origin.x) * frame.dir.x + (p.y - frame.origin.y) * frame.dir.y,
  );
  const v = points.map(
    (p) => (p.y - frame.origin.y) * frame.dir.x - (p.x - frame.origin.x) * frame.dir.y,
  );
  return { u0: Math.min(...u), u1: Math.max(...u), v0: Math.min(...v), v1: Math.max(...v) };
}

/** A section drawn in (u, z) and dragged from v0 to v1. */
function drag(
  frame: Frame,
  section: readonly Vec2[],
  v0: number,
  v1: number,
  holes: readonly Vec2[][] = [],
): string {
  // Standing the section up sends its thickness to -y, hence the swapped signs.
  const angle = (Math.atan2(frame.dir.y, frame.dir.x) * 180) / Math.PI;
  return (
    `${extrude(section, -v1, -v0, holes)} | rot(90, 0, 0) | rot(0, 0, ${num(angle)})` +
    ` | move(${num(frame.origin.x)}, ${num(frame.origin.y)}, 0)`
  );
}

interface Side {
  readonly p: Vec2;
  readonly worked: boolean;
}

/** Footprint in Sculta axes, counter-clockwise, without repeated points. */
function outline(shape: PrismShape): Side[] {
  const worked = new Set(shape.bevel?.edges ?? []);
  const sides = shape.footprint
    .map((p, i) => ({ p: flip(p), worked: worked.has(i) }))
    // A side of no length goes away with its flag; the next one starts at the same place.
    .filter(({ p }, i) => {
      const next = flip(at(shape.footprint, i + 1));
      return Math.hypot(next.x - p.x, next.y - p.y) > 1e-6;
    });
  const points = sides.map((s) => s.p);
  if (!isSimple(points) || Math.abs(signedArea(points)) < 1e-6) {
    throw new Unsupported("su contorno se cruza o no encierra área");
  }
  if (signedArea(points) > 0) return sides;
  return sides.map((_, k) => ({ p: at(points, -1 - k), worked: at(sides, -2 - k).worked }));
}

function prism(shape: PrismShape): string {
  const sides = outline(shape);
  const points = sides.map((s) => s.p);
  const top = shape.top && heights(shape.top, points, (h) => Math.min(h, shape.z1));
  const bottom = shape.bottom && heights(shape.bottom, points, (h) => Math.max(h, shape.z0));
  const high = top ? top.max : shape.z1;
  const low = bottom ? bottom.min : shape.z0;
  if (high - low < 1e-6) throw new Unsupported("no tiene altura");

  const steps = [extrude(points, bottom ? low - PAD : low, top ? high + PAD : high)];
  if (top) {
    steps.push(`intersect(${dragProfile(top, points, low - 3 * PAD)})`);
  }
  if (bottom) {
    steps.push(`intersect(${dragProfile(bottom, points, high + 3 * PAD)})`);
  }
  if (shape.cuts && shape.cuts.length > 0) {
    if (!shape.axis) throw new Unsupported("tiene vanos y no trae su eje");
    const a = flip(shape.axis.a);
    const b = flip(shape.axis.b);
    const frame = { origin: a, dir: unit({ x: b.x - a.x, y: b.y - a.y }) };
    const { u0, u1, v0, v1 } = span(frame, points);
    for (const { outer, holes } of openings(shape.cuts, { u0, u1, low, high })) {
      steps.push(`cut(${drag(frame, outer, v0 - PAD, v1 + PAD, holes)})`);
    }
  }
  if (shape.bevel && shape.bevel.size > 0 && sides.some((s) => s.worked)) {
    if (bottom) throw new Unsupported("un canto trabajado no va bajo un fondo inclinado");
    if (shape.z0 + shape.bevel.size >= (top ? top.min : high)) {
      throw new Unsupported("el canto trabajado es más alto que la pieza");
    }
    steps.push(...bevelCuts(sides, shape.z0, shape.bevel.size, shape.bevel.kind));
  }
  return steps.join(" | ");
}

interface Heights {
  readonly frame: Frame;
  /** (u, z) from one side of the piece to the other, and a bit more. */
  readonly line: readonly Vec2[];
  readonly min: number;
  readonly max: number;
}

function heights(
  profile: HeightProfile,
  points: readonly Vec2[],
  hold: (h: number) => number,
): Heights {
  const frame = { origin: flip(profile.origin), dir: unit(flip(profile.dir)) };
  const { u0, u1 } = span(frame, points);
  const drawn = profile.points;
  const [first, last] = [drawn[0], drawn.at(-1)];
  if (!first || !last) throw new Unsupported("su perfil de alturas viene vacío");
  if (drawn.some((p, i) => i > 0 && p.u < at(drawn, i - 1).u)) {
    throw new Unsupported("su perfil de alturas viene desordenado");
  }
  const raw = [
    { u: Math.min(u0, first.u) - PAD, h: first.h },
    ...drawn,
    { u: Math.max(u1, last.u) + PAD, h: last.h },
  ];
  const line: Vec2[] = [];
  const add = (u: number, h: number) => {
    const y = hold(h);
    const before = line.at(-1);
    if (!before || Math.hypot(before.x - u, before.y - y) > 1e-6) line.push({ x: u, y });
  };
  for (const [i, p] of raw.entries()) {
    const q = raw[i - 1];
    // Where the line goes through the height it is held at, it bends.
    if (q && (hold(q.h) === q.h) !== (hold(p.h) === p.h)) {
      const held = hold(q.h) === q.h ? hold(p.h) : hold(q.h);
      add(q.u + ((held - q.h) / (p.h - q.h)) * (p.u - q.u), held);
    }
    add(p.u, p.h);
  }
  // Only what is over the piece counts for its lowest and highest point.
  const seen = line.filter((p) => p.x > u0 && p.x < u1).map((p) => p.y);
  seen.push(heightAt(line, u0), heightAt(line, u1));
  return { frame, line, min: Math.min(...seen), max: Math.max(...seen) };
}

function heightAt(line: readonly Vec2[], u: number): number {
  const i = line.findIndex((p) => p.x >= u);
  const [a, b] = [at(line, Math.max(i - 1, 0)), at(line, i)];
  return b.x === a.x ? b.y : a.y + ((u - a.x) / (b.x - a.x)) * (b.y - a.y);
}

function dragProfile({ frame, line }: Heights, points: readonly Vec2[], closeAt: number): string {
  const { v0, v1 } = span(frame, points);
  const section = [...line, { x: at(line, -1).x, y: closeAt }, { x: at(line, 0).x, y: closeAt }];
  return drag(frame, section, v0 - PAD, v1 + PAD);
}

interface Loop {
  readonly outer: Vec2[];
  readonly holes: Vec2[][];
}

/**
 * Openings of a wall seen from the front, joined into outlines, so that two of them side by side
 * are one clean cut. What reaches a border of the wall goes past it.
 */
function openings(
  cuts: readonly Cut[],
  wall: { u0: number; u1: number; low: number; high: number },
): Loop[] {
  const rects = cuts
    .filter(
      (c) =>
        c.s1 - c.s0 > EPS &&
        c.z1 - c.z0 > EPS &&
        c.s1 > wall.u0 + EPS &&
        c.s0 < wall.u1 - EPS &&
        c.z1 > wall.low + EPS &&
        c.z0 < wall.high - EPS,
    )
    .map((c) => ({
      x0: c.s0 <= wall.u0 + EPS ? wall.u0 - PAD : c.s0,
      x1: c.s1 >= wall.u1 - EPS ? wall.u1 + PAD : c.s1,
      y0: c.z0 <= wall.low + EPS ? wall.low - PAD : c.z0,
      y1: c.z1 >= wall.high - EPS ? wall.high + PAD : c.z1,
    }));
  const marks = (values: number[]) =>
    values.sort((a, b) => a - b).filter((v, i, all) => i === 0 || v - (all[i - 1] ?? 0) > 1e-6);
  const xs = marks(rects.flatMap((r) => [r.x0, r.x1]));
  const ys = marks(rects.flatMap((r) => [r.y0, r.y1]));
  const open = (i: number, j: number): boolean => {
    const [x0, x1, y0, y1] = [xs[i], xs[i + 1], ys[j], ys[j + 1]];
    if (x0 === undefined || x1 === undefined || y0 === undefined || y1 === undefined) return false;
    const [x, y] = [(x0 + x1) / 2, (y0 + y1) / 2];
    return rects.some((r) => r.x0 < x && x < r.x1 && r.y0 < y && y < r.y1);
  };

  const done = new Set<string>();
  const loops: Loop[] = [];
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < ys.length - 1; j++) {
      if (!open(i, j) || done.has(`${i},${j}`)) continue;
      // Every cell of this opening, and its border walked with the opening on the left.
      const next = new Map<string, [number, number][]>();
      const border = (from: [number, number], to: [number, number]) =>
        next.set(from.join(), [...(next.get(from.join()) ?? []), to]);
      const queue: [number, number][] = [[i, j]];
      done.add(`${i},${j}`);
      for (let cell = queue.pop(); cell; cell = queue.pop()) {
        const [a, b] = cell;
        const visit = (c: number, d: number, from: [number, number], to: [number, number]) => {
          if (!open(c, d)) return border(from, to);
          if (done.has(`${c},${d}`)) return;
          done.add(`${c},${d}`);
          queue.push([c, d]);
        };
        visit(a, b - 1, [a, b], [a + 1, b]);
        visit(a + 1, b, [a + 1, b], [a + 1, b + 1]);
        visit(a, b + 1, [a + 1, b + 1], [a, b + 1]);
        visit(a - 1, b, [a, b + 1], [a, b]);
      }
      const rings = walk(next).map((r) =>
        corners(r.map(([a, b]) => ({ x: at(xs, a), y: at(ys, b) }))),
      );
      loops.push({
        outer: rings.find((r) => signedArea(r) > 0) ?? [],
        holes: rings.filter((r) => signedArea(r) < 0),
      });
    }
  }
  return loops;
}

function walk(next: Map<string, [number, number][]>): [number, number][][] {
  const rings: [number, number][][] = [];
  for (const start of next.keys()) {
    const found: [number, number][] = [];
    for (let to = next.get(start)?.pop(); to; to = next.get(to.join())?.pop()) found.push(to);
    if (found.length > 0) rings.push(found);
  }
  return rings;
}

const corners = (points: readonly Vec2[]): Vec2[] =>
  points.filter((p, i) => {
    const [a, b] = [at(points, i - 1), at(points, i + 1)];
    return (p.x - a.x) * (b.y - p.y) !== (p.y - a.y) * (b.x - p.x);
  });

/** One tool per worked side, with the section of what is taken away. */
function bevelCuts(
  sides: readonly Side[],
  z0: number,
  size: number,
  kind: "chamfer" | "round",
): string[] {
  const points = sides.map((s) => s.p);
  const inner = insetRing(
    points,
    sides.map((s) => s.worked),
    size,
  );
  const sameWay = (p: Vec2, i: number) => {
    const [q, a, b] = [at(points, i + 1), at(inner ?? [], i), at(inner ?? [], i + 1)];
    return (q.x - p.x) * (b.x - a.x) + (q.y - p.y) * (b.y - a.y) > 0;
  };
  if (!inner || !isSimple(inner) || !points.every(sameWay)) {
    throw new Unsupported("el canto trabajado no cabe en su contorno");
  }
  const section: Vec2[] = [
    { x: -size, y: z0 - PAD },
    ...bevelSteps(size, kind).map((s) => ({ x: -s.inset, y: z0 + s.h })),
    { x: PAD, y: z0 + size + PAD },
    { x: PAD, y: z0 - PAD },
  ];

  return sides.flatMap(({ p, worked }, i) => {
    if (!worked) return [];
    const q = at(points, i + 1);
    const along = unit({ x: q.x - p.x, y: q.y - p.y });
    const frame = { origin: p, dir: { x: along.y, y: -along.x } };
    const length = Math.hypot(q.x - p.x, q.y - p.y);
    const isInnerCorner = (k: number) => {
      const [a, b, c] = [at(points, k - 1), at(points, k), at(points, k + 1)];
      return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) < -1e-9;
    };
    // At an outer corner the tool runs past the end. At an inner one that would bite into the
    // rest of the piece, so it stops at the line from the corner to its moved place.
    const slope = (corner: Vec2, moved: Vec2) =>
      ((moved.x - corner.x) * along.x + (moved.y - corner.y) * along.y) / -size;
    const [k0, k1] = [slope(p, at(inner, i)), slope(q, at(inner, i + 1))];
    const v0 = Math.min(0, -k0 * size, k0 * PAD) - PAD;
    const v1 = length + Math.max(0, -k1 * size, k1 * PAD) + PAD;
    const tool = drag(frame, section, v0, v1);
    const [inner0, inner1] = [isInnerCorner(i), isInnerCorner(i + 1)];
    if (!inner0 && !inner1) return [`cut(${tool})`];
    const place = (u: number, v: number): Vec2 => ({
      x: p.x + frame.dir.x * u + along.x * v,
      y: p.y + frame.dir.y * u + along.y * v,
    });
    const [out, back] = [2 * PAD, -size - PAD];
    const keep = [
      place(out, inner0 ? k0 * out : v0 - PAD),
      place(out, inner1 ? length + k1 * out : v1 + PAD),
      place(back, inner1 ? length + k1 * back : v1 + PAD),
      place(back, inner0 ? k0 * back : v0 - PAD),
    ];
    if (!isSimple(keep)) throw new Unsupported("el canto trabajado no cabe en su contorno");
    return [`cut(${tool} | intersect(${extrude(keep, z0 - 2 * PAD, z0 + size + 2 * PAD)}))`];
  });
}

function extrusion({ section, from, to }: ExtrusionShape): string {
  if (Math.abs(from.z - to.z) > EPS) return rising({ section, from, to });
  const outline = section.map((p) => ({ x: p.s, y: p.z + from.z }));
  const clean = outline.filter((p, i) => {
    const next = at(outline, i + 1);
    return Math.hypot(next.x - p.x, next.y - p.y) > 1e-6;
  });
  if (!isSimple(clean) || Math.abs(signedArea(clean)) < 1e-6) {
    throw new Unsupported("su sección se cruza o no encierra área");
  }
  const [a, b] = [flip(from), flip(to)];
  const along = unit({ x: b.x - a.x, y: b.y - a.y });
  // `s` goes to the right of the path.
  return drag(
    { origin: a, dir: { x: along.y, y: -along.x } },
    clean,
    0,
    Math.hypot(b.x - a.x, b.y - a.y),
  );
}

/** A rectangular duct that climbs: seen from its side it is a slanted band, as wide as the duct. */
function rising({ section, from, to }: Pick<ExtrusionShape, "section" | "from" | "to">): string {
  const [ss, zs] = [section.map((p) => p.s), section.map((p) => p.z)];
  const [s0, s1] = [Math.min(...ss), Math.max(...ss)];
  const [z0, z1] = [Math.min(...zs), Math.max(...zs)];
  const corner = (p: { s: number; z: number }): boolean =>
    (p.s === s0 || p.s === s1) && (p.z === z0 || p.z === z1);
  if (section.length !== 4 || !section.every(corner)) {
    throw new Unsupported("solo sube en diagonal una pieza de sección rectangular");
  }
  const [a, b] = [flip(from), flip(to)];
  const run = Math.hypot(b.x - a.x, b.y - a.y);
  if (run < 1e-6 || s1 - s0 < 1e-6 || z1 - z0 < 1e-6) throw new Unsupported("no tiene largo");
  const band = [
    { x: 0, y: from.z + z0 },
    { x: run, y: to.z + z0 },
    { x: run, y: to.z + z1 },
    { x: 0, y: from.z + z1 },
  ];
  // Across the path the tool grows to the left, and `s` to the right.
  return drag({ origin: a, dir: unit({ x: b.x - a.x, y: b.y - a.y }) }, band, -s1, -s0);
}

function tube({ from, to, r0, r1 }: TubeShape): string {
  const [dx, dy, dz] = [to.x - from.x, from.y - to.y, to.z - from.z];
  const length = Math.hypot(dx, dy, dz);
  if (length < 1e-6 || r0 < 0 || r1 < 0 || Math.max(r0, r1) < 1e-6) {
    throw new Unsupported("no tiene largo o radio");
  }
  const tilt = (Math.atan2(Math.hypot(dx, dy), dz) * 180) / Math.PI;
  const heading = (Math.atan2(dy, dx) * 180) / Math.PI;
  return (
    `cone(${num(r0)}, ${num(r1)}, ${num(length)}, segs=${TUBE_SIDES})` +
    ` | rot(0, ${num(tilt)}, 0) | rot(0, 0, ${num(heading)})` +
    ` | move(${num((from.x + to.x) / 2)}, ${num(-(from.y + to.y) / 2)}, ${num((from.z + to.z) / 2)})`
  );
}
