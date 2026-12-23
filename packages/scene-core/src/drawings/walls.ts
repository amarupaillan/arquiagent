import type { Equipment, Wall } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";
import { ceilingHeightAt, type Doc, interiorRooms, shapeHeightAt } from "@arquiagent/plan-core";

import { equipmentSolids } from "../equipment.ts";
import { meshSolid } from "../mesh.ts";
import { insidePolygon, polygonArea } from "../polygon.ts";
import { ASSUMED, inPhase, phaseDoc, planSolids, wallStretches } from "../solids.ts";
import type { Solid, Vec2 } from "../types.ts";
import { wallOutlines } from "../walls.ts";
import {
  ABOUT,
  balloon,
  boundsOf,
  chain,
  clearOf,
  type Level,
  levelMarks,
  lengthText,
  spotOf,
  type Stop,
} from "./notes.ts";
import { type Eye, levelEye, look, type Seen } from "./project.ts";
import type { Balloon, Bounds, CutArea, Drawing, Line, Text } from "./types.ts";

/** One face of a wall as it is seen from inside a room. */
export interface WallView {
  /** `<wall id>:<face>:<room id>`: the same while the plan is the same. */
  readonly id: string;
  /** A, B, C… clockwise from the top wall of the biggest room. */
  readonly letter: string;
  readonly wall_ids: readonly string[];
  /** Name of the room, when somebody named it. */
  readonly space?: string;
  readonly floor_z: number;
  /** Ends of the face, left and right for who looks at it. */
  readonly a: Vec2;
  readonly b: Vec2;
  /** Unit vector from the room to the wall. */
  readonly forward: Vec2;
}

/** Shorter than this, a face is a corner and not a wall to draw (mm). */
const SHORT = 250;
/** Something this close to a wall leans on it (mm). */
const LEANS = 150;
/** Thicker than this at the side of a view, it is a wall cut along and not across (mm). */
const THICK = 700;

export const letterOf = (n: number): string =>
  n < 26 ? String.fromCharCode(65 + n) : letterOf(Math.floor(n / 26) - 1) + letterOf(n % 26);

/** All the wall faces that look into a closed room, and both faces of the partitions inside one. */
export function wallViews(plan: PlanDoc): WallView[] {
  const rooms = roomsOf(plan);
  const outline = new Set(rooms.flatMap((r) => r.sides.flatMap((s) => s.wall_ids)));
  const stretches = wallStretches(plan);
  const found: Omit<WallView, "letter">[] = [];
  for (const room of rooms) {
    const top = room.sides.reduce(
      (best, side, i, all) => (side.inward.y > (all[best]?.inward.y ?? -2) + 1e-6 ? i : best),
      0,
    );
    const sides = [...room.sides.slice(top), ...room.sides.slice(0, top)];
    for (const side of sides) {
      if (side.length < SHORT) continue;
      const forward = { x: -side.inward.x, y: -side.inward.y };
      const [a, b] = leftFirst(side.a, side.b, forward);
      const { x: ax, y: ay } = a;
      found.push({
        id: `${side.wall_ids[0]}:${Math.round(ax)}_${Math.round(ay)}`,
        wall_ids: side.wall_ids,
        ...(room.name === undefined ? {} : { space: room.name }),
        floor_z: room.floor_z,
        a,
        b,
        forward,
      });
    }
    for (const [key, parts] of stretches) {
      const [id, face] = [key.slice(0, key.lastIndexOf(":")), key.slice(key.lastIndexOf(":") + 1)];
      const wall = plan.walls[id];
      if (wall === undefined || outline.has(id)) continue;
      const dir = directionOf(wall);
      const k = face === "left" ? 1 : -1;
      const inward = { x: -dir.y * k, y: dir.x * k };
      const at = (s: number): Vec2 => ({
        x: wall.a.x + dir.x * s + (inward.x * wall.thickness) / 2,
        y: wall.a.y + dir.y * s + (inward.y * wall.thickness) / 2,
      });
      for (const part of parts) {
        if (part.s1 - part.s0 < SHORT) continue;
        const middle = at((part.s0 + part.s1) / 2);
        const inside = { x: middle.x + inward.x * 5, y: middle.y + inward.y * 5 };
        if (!insidePolygon(inside, room.polygon)) continue;
        const forward = { x: -inward.x, y: -inward.y };
        const [a, b] = leftFirst(at(part.s0), at(part.s1), forward);
        found.push({
          id: `${id}:${Math.round(a.x)}_${Math.round(a.y)}`,
          wall_ids: [id],
          ...(room.name === undefined ? {} : { space: room.name }),
          floor_z: room.floor_z,
          a,
          b,
          forward,
        });
      }
    }
  }
  return found.map((view, i) => ({ ...view, letter: letterOf(i) }));
}

function leftFirst(p: Vec2, q: Vec2, forward: Vec2): [Vec2, Vec2] {
  const right = { x: -forward.y, y: forward.x };
  return (q.x - p.x) * right.x + (q.y - p.y) * right.y >= 0 ? [p, q] : [q, p];
}

const directionOf = (w: Wall): Vec2 => {
  const length = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1;
  return { x: (w.b.x - w.a.x) / length, y: (w.b.y - w.a.y) / length };
};

/** Closed rooms of what will be built, the biggest first, clockwise on the page. */
function roomsOf(plan: PlanDoc) {
  const spaces = Object.values(plan.spaces);
  return interiorRooms(phaseDoc(plan, "design"))
    .map((room) => {
      const space = spaces.find((s) => insidePolygon(s.anchor, room.polygon));
      return { ...room, name: space?.name, floor_z: space?.floor_z ?? 0 };
    })
    .sort((p, q) => polygonArea(q.polygon) - polygonArea(p.polygon) || (p.id < q.id ? -1 : 1))
    .map((room) => {
      let turn = 0;
      room.polygon.forEach((p, i) => {
        const q = room.polygon[(i + 1) % room.polygon.length] as Vec2;
        turn += p.x * q.y - q.x * p.y;
      });
      return turn > 0 ? room : { ...room, sides: [...room.sides].reverse() };
    });
}

/** A row of the list that goes with the drawing. */
export interface Item {
  readonly n: string;
  readonly name: string;
  /** Width × depth × height. */
  readonly size: string;
  readonly base: string;
}

/** Something that stands in the view, on the axes of the paper. */
interface Piece {
  readonly id: string;
  readonly name: string;
  readonly x0: number;
  readonly x1: number;
  readonly d0: number;
  readonly d1: number;
  /** Heights over the floor. */
  readonly base: number;
  readonly top: number;
  readonly baseAssumed: boolean;
  readonly topAssumed: boolean;
  /** Nobody measured how wide it is or where it goes. */
  readonly sidesAssumed: boolean;
  /** It goes up to the ceiling: its top is not a height to look for. */
  readonly hangs: boolean;
  readonly size: string;
}

interface Hole {
  readonly x0: number;
  readonly x1: number;
  readonly sill: number;
  readonly head: number;
  readonly sidesAssumed: boolean;
  readonly sillAssumed: boolean;
  readonly headAssumed: boolean;
}

/** Clear stretch between two walls, with the height of its ceiling. */
interface Clear {
  readonly x0: number;
  readonly x1: number;
  readonly floor: number;
  readonly ceiling: (x: number) => Level;
}

/** A view that only needs its notes. The lines are the expensive part and do not depend on the scale. */
export interface RawView {
  readonly seen: Seen;
  readonly pieces: readonly Piece[];
  readonly holes: readonly Hole[];
  readonly clear: readonly Clear[];
  readonly outer: readonly number[];
  /** Places along the view that come from a wall nobody measured. */
  readonly loose: readonly number[];
  /** How far the face of the wall is, in an elevation. */
  readonly face: number;
  /** Tops of the walls that do not reach the ceiling. */
  readonly low: readonly Level[];
  readonly kind: "elevation" | "section";
}

const assumedFact = (plan: PlanDoc, id: string, field: string): boolean =>
  Object.hasOwn(plan.facts, `${id}.${field}`) && plan.facts[`${id}.${field}`]?.sure === "assumed";

const anyAssumed = (plan: PlanDoc, id: string, ...fields: string[]): boolean =>
  Object.keys(plan.facts).some(
    (key) =>
      key.startsWith(`${id}.`) &&
      (fields.length === 0 || fields.includes(key.slice(id.length + 1))) &&
      plan.facts[key]?.sure === "assumed",
  );

const across = (eye: Eye, p: Vec2): number =>
  (p.x - eye.origin.x) * eye.right.x + (p.y - eye.origin.y) * eye.right.y;
const away = (eye: Eye, p: Vec2): number =>
  (p.x - eye.origin.x) * eye.forward.x + (p.y - eye.origin.y) * eye.forward.y;

function ceilingFor(plan: PlanDoc, toPlan: (x: number) => Vec2): (x: number) => Level {
  const zones = Object.values(plan.ceilings).filter(
    (c) => c.polygon && inPhase(c.state ?? "existing", "design"),
  );
  return (x) => {
    const p = toPlan(x);
    // As the model does: where two zones overlap, the lowest one is what is seen from under them.
    const low = zones
      .filter((c) => insidePolygon(p, c.polygon ?? []))
      .map((c) => ({ id: c.id, h: shapeHeightAt(c.shape, p) }))
      .sort((c, e) => c.h - e.h)[0];
    const h = low?.h ?? ceilingHeightAt(plan as Doc, p);
    const guess = low ? anyAssumed(plan, low.id) : assumedFact(plan, "level", "ceiling_h");
    const value = h ?? ASSUMED.ceilingH;
    return { at: -value, value, assumed: h === undefined || guess };
  };
}

/**
 * The face of a wall with what leans on it. Two planes: things are seen from in front of them all, and the
 * building is cut at the foot of the wall, so that a sloped ceiling shows the height it has there.
 */
export function wallRaw(plan: PlanDoc, view: WallView, solids = planSolids(plan).solids): RawView {
  const { forward, a, b } = view;
  const face = levelEye(a, forward);
  const length = across(face, b);
  const pieces = piecesIn(plan, solids, face, view.floor_z);
  const leaning = pieces.filter(
    (p) => p.x1 > 20 && p.x0 < length - 20 && p.d1 > -LEANS && p.d1 < LEANS,
  );
  const deepest = Math.max(600, ...leaning.map((p) => 60 - p.d0));
  // In a corridor the plane never goes past the wall in front.
  const room = facing(plan, face, length);
  const depth = Math.max(50, Math.min(deepest, 1600, room - 20));
  const plane = levelEye({ x: a.x - forward.x * depth, y: a.y - forward.y * depth }, forward);
  // The walls at both sides are part of the view; what is on the other side of them is not.
  // The foot goes a little further from the wall while it would run along another one that sticks out.
  const reach = (at: number): [number, number] => {
    let [from, to] = [0, length];
    const foot = levelEye({ x: a.x - forward.x * at, y: a.y - forward.y * at }, forward);
    for (const [s, t] of crossings(plan, foot)) {
      if (s < 1 && t > -20) from = Math.min(from, s);
      if (t > length - 1 && s < length + 20) to = Math.max(to, t);
    }
    return [from, to];
  };
  const steps = [2, 30, 60, 120, 250].filter((step) => step < depth);
  const foot =
    steps.find((step) => {
      const [s, t] = reach(step);
      return s > -THICK && t < length + THICK;
    }) ?? depth;
  const [from, to] = reach(foot);
  const building = (s: Solid): boolean =>
    s.entity_type === "wall" ||
    s.entity_type === "floor" ||
    s.entity_type === "ceiling" ||
    (s.entity_type === "opening" &&
      !view.wall_ids.includes(plan.openings[s.entity]?.wall_id ?? ""));
  const eye: Eye = {
    ...plane,
    from: from - 1,
    to: to + 1,
    further: (s) => (building(s) ? depth - foot : 0),
  };
  const behind = new Set(pieces.filter((p) => p.d0 > 1).map((p) => p.id));
  const whole = look(
    solids.filter((s) => !behind.has(s.entity)),
    eye,
  );
  const seen = { ...whole, lines: insideCuts(whole) };
  const holes = Object.values(plan.openings)
    .filter((o) => view.wall_ids.includes(o.wall_id))
    .flatMap((o): Hole[] => {
      const wall = plan.walls[o.wall_id] as Wall;
      if (!inPhase(o.state ?? wall.kind, "design")) return [];
      const dir = directionOf(wall);
      const [p, q] = [o.offset, o.offset + o.width].map((s) =>
        across(eye, { x: wall.a.x + dir.x * s, y: wall.a.y + dir.y * s }),
      ) as [number, number];
      const [x0, x1] = [Math.max(0, Math.min(p, q)), Math.min(length, Math.max(p, q))];
      if (x1 - x0 < 20) return [];
      const usual = {
        door: { sill: 0, head: ASSUMED.doorHead },
        pass: { sill: 0, head: ASSUMED.passHead },
        window: { sill: ASSUMED.windowSill, head: ASSUMED.windowHead },
      }[o.type];
      return [
        {
          x0,
          x1,
          sill: o.sill ?? usual.sill,
          head: o.head ?? usual.head,
          sidesAssumed: anyAssumed(plan, o.id, "offset", "width"),
          sillAssumed:
            (o.sill === undefined && o.type === "window") || assumedFact(plan, o.id, "sill"),
          headAssumed: o.head === undefined || assumedFact(plan, o.id, "head"),
        },
      ];
    });
  const inFront = (x: number): Vec2 => ({
    x: a.x + eye.right.x * x - forward.x * 0.5,
    y: a.y + eye.right.y * x - forward.y * 0.5,
  });
  return {
    kind: "elevation",
    seen,
    // Whatever stands behind the plane but leans on another wall is drawn and listed, not dimensioned.
    pieces: pieces
      .map((p) => ({ ...p, d0: p.d0 + depth, d1: p.d1 + depth }))
      .filter((p) => p.d1 > 1 && p.d0 < depth + 1 && p.x1 > 0 && p.x0 < length)
      .sort((p, q) => p.x0 - q.x0),
    holes,
    clear: [{ x0: 0, x1: length, floor: view.floor_z, ceiling: ceilingFor(plan, inFront) }],
    outer: [0, length],
    loose: view.wall_ids.some((id) => assumedFact(plan, id, "length")) ? [0, length] : [],
    face: depth,
    low: view.wall_ids.flatMap((id): Level[] => {
      const height = plan.walls[id]?.height;
      if (height === undefined) return [];
      return [
        { at: -(view.floor_z + height), value: height, assumed: assumedFact(plan, id, "height") },
      ];
    }),
  };
}

/** Without what sticks out over the ceiling or under the floor: it belongs to other rooms. */
function insideCuts({ cuts, lines }: Seen): Line[] {
  const edges = cuts.flatMap((cut) =>
    cut.rings.flatMap((ring) =>
      ring.map((p, i) => [p, ring[(i + 1) % ring.length] as Vec2] as const),
    ),
  );
  return lines.filter(({ a, b, role }) => {
    if (role === "equipment" || role === "opening") return true;
    const [x, y] = [(a.x + b.x) / 2, (a.y + b.y) / 2];
    const ys = edges
      .filter(([p, q]) => p.x > x !== q.x > x)
      .map(([p, q]) => p.y + ((q.y - p.y) * (x - p.x)) / (q.x - p.x));
    return ys.length < 2 || (y > Math.min(...ys) - 0.5 && y < Math.max(...ys) + 0.5);
  });
}

/** Where a plane goes through the walls that will be there. */
const crossings = (plan: PlanDoc, eye: Eye): [number, number][] =>
  [
    ...wallOutlines(Object.values(plan.walls).filter((w) => inPhase(w.kind, "design"))).values(),
  ].flatMap(({ footprint }) => stretchesOf(footprint, eye));

/** Distance from a face to the nearest wall that looks at it. */
function facing(plan: PlanDoc, face: Eye, length: number): number {
  let nearest = Infinity;
  for (const { polygon } of roomsOf(plan)) {
    polygon.forEach((p, i) => {
      const q = polygon[(i + 1) % polygon.length] as Vec2;
      const [d, e] = [-away(face, p), -away(face, q)];
      if (Math.abs(d - e) > 20 || Math.min(d, e) < 50) return;
      const [x0, x1] = [across(face, p), across(face, q)].sort((s, t) => s - t) as [number, number];
      if (Math.min(x1, length) - Math.max(x0, 0) > 100) nearest = Math.min(nearest, d, e);
    });
  }
  return nearest;
}

const metres = (mm: number, assumed = false): string => lengthText(mm, "m", assumed);

/** Equipment, columns, ducts and soffits, wherever they are. */
function piecesIn(plan: PlanDoc, solids: readonly Solid[], eye: Eye, floor: number): Piece[] {
  const parts = new Map<string, Solid[]>();
  for (const solid of solids) {
    if (!["equipment", "element", "soffit"].includes(solid.entity_type)) continue;
    const known = parts.get(solid.entity);
    if (known) known.push(solid);
    else parts.set(solid.entity, [solid]);
  }
  return [...parts].map(([id, own]): Piece => {
    let [low, high] = [Infinity, -Infinity];
    const points: Vec2[] = [];
    for (const { positions } of own.map(meshSolid)) {
      for (let i = 0; i < positions.length; i += 3) {
        points.push({ x: positions[i] as number, y: positions[i + 1] as number });
        low = Math.min(low, positions[i + 2] as number);
        high = Math.max(high, positions[i + 2] as number);
      }
    }
    const equipment = plan.equipment[id];
    // A handle that sticks out is not the width of the piece.
    const [xs, ds] = [across, away].map((to) =>
      (equipment ? cornersOf(equipment) : points)
        .map((p) => to(eye, p))
        .reduce<[number, number]>(
          ([s, t], v) => [Math.min(s, v), Math.max(t, v)],
          [Infinity, -Infinity],
        ),
    ) as [[number, number], [number, number]];
    const missing = equipment ? equipmentSolids(equipment).assumed : [];
    const base = low - floor;
    const top = equipment?.height === undefined ? high - floor : base + equipment.height;
    // Of what is not equipment, the model says if some of its measures were made up.
    const guess = equipment === undefined && (own.some((s) => s.assumed) || anyAssumed(plan, id));
    const topAssumed =
      guess ||
      missing.includes("height") ||
      missing.includes("base_z") ||
      assumedFact(plan, id, "height") ||
      assumedFact(plan, id, "base_z");
    const [w, d] = equipment
      ? [equipment.footprint.w, equipment.footprint.d]
      : [xs[1] - xs[0], ds[1] - ds[0]];
    const loose = assumedFact(plan, id, "footprint") || (guess && anyAssumed(plan, id));
    return {
      id,
      name: equipment?.label ?? nameOf(plan, id),
      x0: xs[0],
      x1: xs[1],
      d0: ds[0],
      d1: ds[1],
      base,
      top,
      baseAssumed: guess || missing.includes("base_z") || assumedFact(plan, id, "base_z"),
      topAssumed,
      sidesAssumed: loose || assumedFact(plan, id, "position"),
      hangs: Object.hasOwn(plan.soffits, id),
      size: `${metres(w, loose)} × ${metres(d, loose)} × ${metres(top - base, guess || missing.includes("height") || assumedFact(plan, id, "height"))}`,
    };
  });
}

function cornersOf({ position, rotation, footprint }: Equipment): Vec2[] {
  const angle = (rotation * Math.PI) / 180;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return [-1, 1].flatMap((i) =>
    [-1, 1].map((j) => {
      const [x, y] = [(i * footprint.w) / 2, (j * footprint.d) / 2];
      return { x: position.x + x * c - y * s, y: position.y + x * s + y * c };
    }),
  );
}

const ELEMENTS = {
  column: "Pilar",
  beam: "Viga",
  duct: "Ducto",
  counter: "Mesón de obra",
  plinth: "Zócalo",
} as const;

function nameOf(plan: PlanDoc, id: string): string {
  const element = plan.elements[id];
  return element ? (element.label ?? ELEMENTS[element.type]) : "Cenefa";
}

/** Where a section goes through, from left to right on the plan. */
export interface SectionLine {
  readonly a: Vec2;
  readonly b: Vec2;
  /** Look to the other side of the line. */
  readonly flip?: boolean;
}

/** Shorter than this, the line is a slip of the hand (mm). */
export const SHORTEST_SECTION = 300;
/** A line that stops this close to a wall was meant to go through it (mm). */
const REACH = 400;

/** The model cut along a line: what it goes through, and whatever is seen behind. */
export function sectionRaw(
  plan: PlanDoc,
  line: SectionLine,
  solids = planSolids(plan).solids,
): RawView | undefined {
  const [p, q] = line.flip ? [line.b, line.a] : [line.a, line.b];
  const length = Math.hypot(q.x - p.x, q.y - p.y);
  if (!(length >= SHORTEST_SECTION)) return undefined;
  const right = { x: (q.x - p.x) / length, y: (q.y - p.y) / length };
  const eye = levelEye(p, { x: right.y || 0, y: -right.x || 0 });
  const crossed = crossings(plan, eye);
  let [from, to] = [0, length];
  for (const [s, t] of crossed) {
    if (t > from - REACH && s <= from + 1) from = Math.min(from, s);
    if (s < to + REACH && t >= to - 1) to = Math.max(to, t);
  }
  const seen = look(solids, { ...eye, from: from - 40, to: to + 40 });
  if (seen.crossed.size === 0) return undefined;
  const toPlan = (x: number): Vec2 => ({ x: p.x + right.x * x, y: p.y + right.y * x });
  const clear = roomsOf(plan)
    .flatMap((room) =>
      stretchesOf(room.polygon, eye).map(([s, t]) => ({
        x0: Math.max(s, from),
        x1: Math.min(t, to),
        floor: room.floor_z,
        ceiling: ceilingFor(plan, toPlan),
      })),
    )
    .filter((c) => c.x1 - c.x0 > 50)
    .sort((c, e) => c.x0 - e.x0);
  return {
    kind: "section",
    seen,
    pieces: piecesIn(plan, solids, eye, 0)
      .filter((piece) => piece.d1 > 1 && piece.x1 > from && piece.x0 < to)
      .sort((c, e) => c.x0 - e.x0),
    holes: [],
    clear,
    outer: crossed.filter(([s, t]) => t > from - 1 && s < to + 1).flat(),
    loose: loosePlaces(plan, eye),
    face: 0,
    low: [],
  };
}

/** Faces that a section goes through and whose place depends on a wall that nobody measured. */
function loosePlaces(plan: PlanDoc, eye: Eye): number[] {
  const sideways = Object.values(plan.walls).filter((w) => {
    const dir = directionOf(w);
    return (
      assumedFact(plan, w.id, "length") &&
      Math.abs(dir.x * eye.right.x + dir.y * eye.right.y) > 0.05
    );
  });
  const rooms = roomsOf(plan)
    .filter((room) => sideways.some((w) => room.sides.some((s) => s.wall_ids.includes(w.id))))
    .flatMap((room) => stretchesOf(room.polygon, eye).flat());
  const walls = [
    ...wallOutlines(
      Object.values(plan.walls).filter(
        (w) => inPhase(w.kind, "design") && assumedFact(plan, w.id, "thickness"),
      ),
    ).values(),
  ].flatMap(({ footprint }) => stretchesOf(footprint, eye).flat());
  return [...rooms, ...walls];
}

/** Where a line goes in and out of a polygon, along the right hand of the eye. */
function stretchesOf(polygon: readonly Vec2[], eye: Eye): [number, number][] {
  const stops: number[] = [];
  polygon.forEach((p, i) => {
    const q = polygon[(i + 1) % polygon.length] as Vec2;
    const [d, e] = [away(eye, p), away(eye, q)];
    if (d >= 0 === e >= 0) return;
    const t = d / (d - e);
    stops.push(across(eye, p) + (across(eye, q) - across(eye, p)) * t);
  });
  stops.sort((s, t) => s - t);
  return stops.flatMap((s, i): [number, number][] =>
    i % 2 === 0 && stops[i + 1] !== undefined ? [[s, stops[i + 1] as number]] : [],
  );
}

/** Puts dimensions, heights and numbers, with letters `size` millimetres high on the real thing. */
export function annotate(raw: RawView, size: number): { drawing: Drawing; items: Item[] } {
  const { seen } = raw;
  const shape = boundsOf([
    ...seen.cuts.flatMap((c) => c.rings.flat()),
    ...seen.lines.flatMap((l) => [l.a, l.b]),
  ]);
  const balloons: Balloon[] = [];
  const items: Item[] = [];
  const shown = raw.pieces.filter((piece) => {
    const floor = floorAt(raw);
    const box: Bounds = {
      min_x: piece.x0,
      max_x: piece.x1,
      min_y: -(floor + piece.top),
      max_y: -(floor + piece.base),
    };
    const n = String(items.length + 1);
    const at = spotOf(seen, { entity: piece.id, box }, balloons, size);
    if (at === undefined) return false;
    balloons.push(balloon(at, n, size));
    items.push({
      n,
      name: piece.name,
      size: piece.size,
      base: metres(piece.base, piece.baseAssumed),
    });
    return true;
  });

  const options = { size, unit: "m" as const };
  const gap = size * 2.4;
  const dims = [];
  const levels: Level[] = [];
  const first = raw.clear[0];
  const last = raw.clear.at(-1);
  let below = shape.max_y;

  const stop = (at: number, assumed = false): Stop => ({
    at,
    assumed: assumed || raw.loose.some((x) => Math.abs(x - at) < 1),
  });

  if (raw.kind === "elevation" && first) {
    const [x0, x1] = [first.x0, first.x1];
    const inside = (x: number): number => Math.min(x1, Math.max(x0, x));
    const leaning = shown.filter((p) => p.d1 > raw.face - LEANS);
    const standing = leaning.filter((p) => p.base < 300);
    const hung = leaning.filter((p) => p.base >= 300);
    const ends = [stop(x0), stop(x1)];
    const floor = -first.floor;
    if (standing.length > 0) {
      below += gap;
      const stops = standing.flatMap((p) => [
        stop(inside(p.x0), p.sidesAssumed),
        stop(inside(p.x1), p.sidesAssumed),
      ]);
      dims.push(...chain([...ends, ...stops], { ...options, axis: "x", line: below, from: floor }));
    }
    below += gap;
    dims.push(...chain(ends, { ...options, axis: "x", line: below, from: floor }));
    if (hung.length + raw.holes.length > 0) {
      const stops = [...hung, ...raw.holes].flatMap((p) => [
        stop(inside(p.x0), p.sidesAssumed),
        stop(inside(p.x1), p.sidesAssumed),
      ]);
      const line = shape.min_y - size * 1.5;
      dims.push(...chain([...ends, ...stops], { ...options, axis: "x", line, from: shape.min_y }));
    }
    const roof = first.ceiling(x0 + 0.5);
    const upright = { ...options, axis: "y" as const, from: x0 };
    const holes = raw.holes.flatMap((h): Stop[] => [
      { at: floor - h.sill, assumed: h.sillAssumed },
      { at: floor - h.head, assumed: h.headAssumed },
    ]);
    let line = shape.min_x - size * 1.2;
    const tops = raw.low.filter((l) => l.at > roof.at + 1);
    if (raw.holes.length + tops.length > 0) {
      dims.push(...chain([{ at: floor }, ...holes, ...tops, roof], { ...upright, line }));
      line -= gap;
    }
    dims.push(...chain([{ at: floor }, roof], { ...upright, line }));
    for (const p of leaning) levels.push(...levelsOf(p, first.floor));
  }

  if (raw.kind === "section") {
    const stops = [...raw.outer, ...raw.clear.flatMap((c) => [c.x0, c.x1])].map((at) => stop(at));
    below += gap;
    dims.push(...chain(stops, { ...options, axis: "x", line: below, from: shape.max_y }));
    if (stops.length > 2) {
      const xs = stops.map((s) => s.at);
      below += gap;
      const ends = [Math.min(...xs), Math.max(...xs)].map((at) => stop(at, raw.loose.length > 0));
      dims.push(...chain(ends, { ...options, axis: "x", line: below, from: shape.max_y }));
    }
    for (const c of raw.clear) {
      const x = c.x0 + Math.min(size * 2, (c.x1 - c.x0) / 3);
      dims.push(
        ...chain([{ at: -c.floor }, c.ceiling(x)], { ...options, axis: "y", line: x, from: x }),
      );
    }
    for (const p of shown) if (seen.crossed.has(p.id)) levels.push(...levelsOf(p, 0));
  }

  if (last) {
    const roof = last.ceiling(last.x1 - 0.5);
    // An elevation counts from the floor of its room; a section, that may go through several, from ±0.
    const zero = raw.kind === "elevation" ? last.floor : 0;
    for (const c of raw.clear) levels.push({ at: -c.floor, value: c.floor - zero });
    levels.push({ ...roof, value: roof.value - zero });
  }
  const { marks, texts } = levelMarks(levels, { ...options, x: shape.max_x + size * 0.6 });
  const corners = [
    { x: shape.min_x, y: shape.min_y },
    { x: shape.max_x, y: shape.max_y },
  ];
  return {
    items,
    drawing: {
      bounds: boundsOf(corners, { dims, texts, balloons }),
      cuts: seen.cuts,
      lines: clearOf(seen.lines, balloons),
      marks,
      dims,
      texts,
      balloons,
    },
  };
}

const floorAt = (raw: RawView): number =>
  raw.kind === "elevation" ? (raw.clear[0]?.floor ?? 0) : 0;

const levelsOf = (p: Piece, floor: number): Level[] => [
  ...(p.hangs ? [] : [{ at: -(floor + p.top), value: p.top, assumed: p.topAssumed }]),
  ...(p.base > 1 ? [{ at: -(floor + p.base), value: p.base, assumed: p.baseAssumed }] : []),
];

/** The plan in small, to know where each view is taken from. */
export function keyDrawing(
  plan: PlanDoc,
  views: readonly WallView[],
  current: { readonly view?: string; readonly section?: SectionLine },
  size: number,
): Drawing {
  const walls = Object.values(plan.walls).filter((w) => inPhase(w.kind, "design"));
  const cuts = [...wallOutlines(walls)].map(([entity, { footprint }]): CutArea => ({
    entity,
    role: "wall",
    state: "existing",
    rings: [footprint],
  }));
  const balloons: Balloon[] = [];
  const texts = views.flatMap((view): Text[] => {
    const at = {
      x: (view.a.x + view.b.x) / 2 - view.forward.x * size * 1.1,
      y: (view.a.y + view.b.y) / 2 - view.forward.y * size * 1.1,
    };
    if (view.id === current.view) {
      balloons.push(balloon(at, view.letter, size));
      return [];
    }
    return current.section
      ? []
      : [{ at, text: view.letter, size: size * 0.8, align: "center" as const }];
  });
  const marks: [Vec2, Vec2][] = [];
  if (current.section) {
    const { a, b, flip } = current.section;
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const along = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    const k = flip ? -1 : 1;
    const ahead = { x: along.y * k, y: -along.x * k };
    /** From an end of the line: outwards, and towards where it looks. */
    const from = (end: Vec2, out: number, on: number): Vec2 => ({
      x: end.x + (along.x * out + ahead.x * on) * size,
      y: end.y + (along.y * out + ahead.y * on) * size,
    });
    for (const [end, out] of [
      [a, -1.6],
      [b, 1.6],
    ] as const) {
      const tip = from(end, out, 1.6);
      marks.push([end, from(end, out, 0)], [from(end, out, 0), tip]);
      marks.push([tip, from(end, out - 0.4, 0.9)], [tip, from(end, out + 0.4, 0.9)]);
      texts.push({ at: from(end, out * 1.6, 0.6), text: "A", size, align: "center" });
    }
    marks.push([a, b]);
  }
  return {
    bounds: boundsOf([...cuts.flatMap((c) => c.rings.flat()), ...marks.flat()], {
      texts,
      balloons,
    }),
    cuts,
    lines: [],
    marks,
    dims: [],
    texts,
    balloons,
  };
}

export const usesAbout = (drawing: Drawing, items: readonly Item[]): boolean =>
  drawing.dims.some((d) => d.assumed) ||
  drawing.texts.some((t) => t.text.includes(ABOUT)) ||
  items.some((i) => `${i.size}${i.base}`.includes(ABOUT));
