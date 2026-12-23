import { classifyEquipment, type Doc } from "@arquiagent/plan-core";
import { add, dist, dot, place, type Point, type Pose, scale, spin, sub } from "./geometry.ts";
import { facing, type Hole, type RoomView, roomsOf, together } from "./room.ts";

/**
 * Puts what was surveyed over a room of the plan. It turns and it slides. It never stretches and
 * never mirrors: if the size does not match, that is an error to tell, not to hide.
 *
 * Every number marked [P] is a starting point, to be set with real rooms.
 */

/** Below this many errors, two measures are the same. From `SURE` on, they are different. */
export const SAME = 2;
export const SURE = 3;

/** A wall further than this is another wall. [P] */
export const SAME_WALL_MM = 800;
/** What each match is worth. One metre of wall is 1. */
const HOLE_WORTH = 1.5;
/** Equipment moves around: it only helps to choose. */
const PIECE_WORTH = 0.3;
const PIECE_NEAR_MM = 300;
/** Two answers closer than this are the same good: a door tells them apart, a table does not. [P] */
const MARGIN = 2;
/** Less than this in common, and the survey is not of this room. [P] */
const MIN_SCORE = 0.6;
/** Only the longest faces are tried one against another. */
const TRIED_SIDES = 12;
const REFINED = 24;
/** The same turn and a shift under this: the same place, and a wall that nobody knows which is. */
const SLIDE_MM = 1000;
const SAME_TURN = (5 * Math.PI) / 180;
/** A tape or a reference misread is off by this much, not more. [P] */
const RATIO = { min: 0.02, max: 0.25 };

export interface Placement {
  /** Id of the room of the plan. */
  readonly room: string;
  readonly pose: Pose;
  /** Other places as good as this one, a wall further: one dimension of the room does not match. */
  readonly slides: readonly Pose[];
  /** From 0 to 1: how much of the two rooms is the same. */
  readonly score: number;
}

export type Fit =
  | { readonly status: "placed"; readonly placement: Placement }
  /** Several places are as good. A person touches the right one. */
  | { readonly status: "ask"; readonly placements: readonly Placement[]; readonly message: string }
  /** The shape matches but everything is bigger or smaller. `ratio`: survey over plan. */
  | { readonly status: "scale"; readonly ratio: number; readonly message: string }
  | { readonly status: "none"; readonly message: string };

interface Candidate {
  readonly room: RoomView;
  readonly pose: Pose;
  readonly value: number;
  readonly score: number;
}

export interface FitOptions {
  /** The room that the person touched. Without it, every room is tried. */
  readonly room?: string | undefined;
}

/** The surveyed room: the biggest one, because a thick pillar may leave a tiny one inside. */
export function surveyedRoom(survey: Doc): RoomView | null {
  const size = ({ sides }: RoomView): number => sides.reduce((sum, { length }) => sum + length, 0);
  return roomsOf(survey, "survey").sort((a, b) => size(b) - size(a))[0] ?? null;
}

export function fitSurvey(survey: Doc, plan: Doc, options: FitOptions = {}): Fit {
  const seen = surveyedRoom(survey);
  if (!seen) return { status: "none", message: "El levantamiento no tiene una pieza cerrada." };
  const rooms = roomsOf(plan, "plan").filter(({ id }) => (options.room ?? id) === id);
  if (rooms.length === 0) {
    return { status: "none", message: "El plano no tiene un recinto cerrado para comparar." };
  }
  const found = rooms.flatMap((room) => candidates(seen, room));
  const top = best(found);
  const scaled = scaleError(seen, rooms, top?.value ?? Number.NEGATIVE_INFINITY);
  if (scaled !== null) {
    const percent = Math.abs(scaled - 1) * 100;
    const text = percent
      .toFixed(percent < 10 ? 1 : 0)
      .replace(".", ",")
      .replace(",0", "");
    return {
      status: "scale",
      ratio: scaled,
      message: `Todo el levantamiento mide ${text}% ${scaled > 1 ? "más" : "menos"} que el plano. Revise la medida que se usó para darle el tamaño.`,
    };
  }
  if (!top || top.score < MIN_SCORE) {
    return { status: "none", message: "El levantamiento no se parece a ningún recinto del plano." };
  }
  const placements = grouped(
    seen,
    found.filter(({ value }) => value > top.value - MARGIN),
  );
  const [first] = placements;
  if (first && placements.length === 1) return { status: "placed", placement: first };
  return {
    status: "ask",
    placements,
    message: "El levantamiento calza igual de bien en más de una posición. Elija la correcta.",
  };
}

const best = (list: readonly Candidate[]): Candidate | undefined =>
  list.reduce<Candidate | undefined>(
    (top, item) => (top === undefined || item.value > top.value + 1e-9 ? item : top),
    undefined,
  );

const longest = ({ sides }: RoomView) =>
  [...sides].sort((a, b) => b.length - a.length).slice(0, TRIED_SIDES);

/** Each long face on each long face, by one end and by the other. */
function starts(seen: RoomView, room: RoomView): Pose[] {
  return longest(seen).flatMap((s) =>
    longest(room).flatMap((p) => {
      const angle = Math.atan2(p.dir.y, p.dir.x) - Math.atan2(s.dir.y, s.dir.x);
      return [
        { angle, shift: sub(p.a, spin(s.a, angle)) },
        { angle, shift: sub(p.b, spin(s.b, angle)) },
      ];
    }),
  );
}

function candidates(seen: RoomView, room: RoomView): Candidate[] {
  const rough = starts(seen, room)
    .map((pose) => ({ pose, value: valueOf(seen, room, pose, 2).value }))
    .sort((a, b) => b.value - a.value);
  const kept: Pose[] = [];
  for (const { pose } of rough) {
    if (kept.length === REFINED) break;
    if (!kept.some((other) => apart(seen, pose, other) < 5)) kept.push(pose);
  }
  return kept.map((start) => refined(seen, room, start));
}

function refined(seen: RoomView, room: RoomView, start: Pose): Candidate {
  const pose = refine(seen, room, start);
  const [before, after] = [valueOf(seen, room, start), valueOf(seen, room, pose)];
  return after.value >= before.value - 1e-6
    ? { room, pose, ...after }
    : { room, pose: start, ...before };
}

/** 1 while the difference is within the error, and down to 0 where it is surely a difference. */
const closeness = (off: number, error: number, loose: number): number =>
  Math.min(1, Math.max(0, (SURE - Math.abs(off) / (error * loose)) / (SURE - SAME)));

/**
 * How far an opening is from another one, along its wall. If the wall is somewhere else, the opening
 * went with it: it says nothing about which of the two is right. null: they are not in the same wall.
 */
function alongWall(seen: RoomView, room: RoomView, s: Hole, p: Hole, pose: Pose): number | null {
  const [from, to] = [seen.sides[s.side], room.sides[p.side]];
  if (!from || !to || dot(spin(from.dir, pose.angle), to.dir) < 0.95) return null;
  const step = sub(place(s.center, pose), p.center);
  return Math.abs(dot(step, to.inward)) > SAME_WALL_MM ? null : dot(step, to.dir);
}

/** How much is the same in the two, less what is only in one. */
function valueOf(
  seen: RoomView,
  room: RoomView,
  pose: Pose,
  loose = 1,
): { value: number; score: number } {
  let same = 0;
  const left = room.sides.map(({ length }) => length);
  for (const s of seen.sides) {
    const [a, b] = [place(s.a, pose), place(s.b, pose)];
    let credit = 0;
    let to = -1;
    room.sides.forEach((p, i) => {
      const face = facing(a, b, p, s.error);
      if (!face) return;
      const worth =
        Math.min(face.shared, left[i] ?? 0) *
        closeness(face.off, together(s.error, p.error), loose);
      if (worth > credit) [credit, to] = [worth, i];
    });
    if (to >= 0) left[to] = (left[to] ?? 0) - credit;
    same += credit / 1000;
  }
  const holes = new Set(room.holes);
  for (const s of seen.holes) {
    let credit = 0;
    let to: Hole | undefined;
    for (const p of holes) {
      const off = alongWall(seen, room, s, p, pose);
      if (off === null) continue;
      const worth =
        closeness(off, together(s.error, p.error), loose) *
        closeness(s.width - p.width, together(s.error, p.error) * 2, loose) *
        (s.type === p.type ? 1 : 0.5);
      if (worth > credit) [credit, to] = [worth, p];
    }
    if (to) holes.delete(to);
    same += credit * HOLE_WORTH;
  }
  const pieces = new Set(room.pieces);
  for (const s of seen.pieces) {
    const kind = classifyEquipment(s);
    const at = place(s.position, pose);
    const to = [...pieces].find(
      (p) => dist(at, p.position) < PIECE_NEAR_MM && classifyEquipment(p) === kind,
    );
    if (!to || kind === "unknown") continue;
    pieces.delete(to);
    same += PIECE_WORTH;
  }
  const weigh = ({ sides, holes: list }: RoomView): number =>
    sides.reduce((sum, { length }) => sum + length / 1000, 0) + list.length * HOLE_WORTH;
  const all = weigh(seen) + weigh(room);
  return { value: 2 * same - all / 2, score: Math.min(1, (2 * same) / all) };
}

/**
 * What does not match pulls less and less. Without this, a wall that is off is shared out among all
 * the others, and nobody sees it.
 */
const pull = (off: number, error: number): number =>
  Math.max(0, 1 - (off / (error * SURE)) ** 2) ** 2 / error ** 2;

/**
 * Least squares with the walls and doors that do match. The ones that do not are left out on
 * purpose: they are the differences that we are looking for, and they must not pull.
 */
function refine(seen: RoomView, room: RoomView, start: Pose): Pose {
  const center = scale(
    seen.sides.reduce((sum, { a }) => add(sum, a), { x: 0, y: 0 }),
    1 / seen.sides.length,
  );
  let pose = start;
  for (let turn = 0; turn < 5; turn += 1) {
    const pivot = place(center, pose);
    const rows: { n: Point; at: Point; off: number; weight: number }[] = [];
    for (const s of seen.sides) {
      const [a, b] = [place(s.a, pose), place(s.b, pose)];
      for (const p of room.sides) {
        const face = facing(a, b, p, s.error);
        const error = together(s.error, p.error);
        if (!face || Math.abs(face.off) > error * SURE) continue;
        for (const end of [a, b]) {
          const off = dot(sub(end, p.a), p.inward);
          rows.push({ n: p.inward, at: end, off, weight: (pull(off, error) * face.shared) / 2000 });
        }
      }
    }
    for (const s of seen.holes) {
      const at = place(s.center, pose);
      for (const p of room.holes) {
        const n = room.sides[p.side]?.dir;
        const off = alongWall(seen, room, s, p, pose);
        const error = together(s.error, p.error);
        if (!n || off === null || s.type !== p.type || Math.abs(off) > error * SURE) continue;
        rows.push({ n, at, off, weight: pull(off, error) });
      }
    }
    const step = solve(rows, pivot);
    if (!step) return pose;
    // It turns around the middle of the room, so that a small turn does not throw it away.
    const shift = add(add(pivot, step.shift), spin(scale(pivot, -1), step.angle));
    pose = { angle: pose.angle + step.angle, shift: add(spin(pose.shift, step.angle), shift) };
  }
  return pose;
}

/** Smallest turn and shift that take the rows to 0. Lengths go in metres so that all weigh alike. */
function solve(
  rows: readonly { n: Point; at: Point; off: number; weight: number }[],
  pivot: Point,
): Pose | null {
  if (rows.length === 0) return null;
  const m = [0, 1, 2].map(() => [0, 0, 0, 0]);
  const top = Math.max(...rows.map(({ weight }) => weight));
  for (const { n, at, off, weight } of rows) {
    const r = sub(at, pivot);
    const line = [(-r.y * n.x + r.x * n.y) / 1000, n.x, n.y];
    const w = weight / top;
    for (const i of [0, 1, 2]) {
      const row = m[i] as number[];
      for (const j of [0, 1, 2]) row[j] = (row[j] ?? 0) + w * (line[i] ?? 0) * (line[j] ?? 0);
      row[3] = (row[3] ?? 0) - w * (line[i] ?? 0) * off;
    }
  }
  // Where nothing says how far to go, it stays.
  for (const i of [0, 1, 2]) (m[i] as number[])[i] = ((m[i] as number[])[i] ?? 0) + 1e-6;
  for (const i of [0, 1, 2]) {
    const pivotRow = m[i] as number[];
    for (const j of [0, 1, 2]) {
      if (j === i) continue;
      const row = m[j] as number[];
      const k = (row[i] ?? 0) / (pivotRow[i] ?? 1);
      for (let c = i; c < 4; c += 1) row[c] = (row[c] ?? 0) - k * (pivotRow[c] ?? 0);
    }
  }
  const [angle = 0, x = 0, y = 0] = m.map((row, i) => (row[3] ?? 0) / (row[i] ?? 1));
  return { angle: angle / 1000, shift: { x, y } };
}

/** The most that a corner of the survey moves between two poses. */
const apart = (seen: RoomView, p: Pose, q: Pose): number =>
  Math.max(...seen.sides.map(({ a }) => dist(place(a, p), place(a, q))));

const turned = (p: Pose, q: Pose): boolean => Math.cos(p.angle - q.angle) < Math.cos(SAME_TURN);

/** Joins the answers that are the same place. */
function grouped(seen: RoomView, list: readonly Candidate[]): Placement[] {
  const error = Math.max(...seen.sides.map((side) => together(side.error, 0)));
  const groups: Candidate[][] = [];
  for (const item of [...list].sort((a, b) => b.value - a.value)) {
    const group = groups.find(
      ([first]) =>
        first &&
        first.room.id === item.room.id &&
        !turned(first.pose, item.pose) &&
        apart(seen, first.pose, item.pose) < SLIDE_MM,
    );
    if (!group) groups.push([item]);
    // The same answer, reached from another corner.
    else if (group.every(({ pose }) => apart(seen, pose, item.pose) > error)) group.push(item);
  }
  return groups.flatMap(([first, ...rest]) =>
    first
      ? [
          {
            room: first.room.id,
            pose: first.pose,
            slides: rest.slice(0, 3).map(({ pose }) => pose),
            score: first.score,
          },
        ]
      : [],
  );
}

/**
 * Would it match if everything were bigger or smaller by the same? Only when the room is off in two
 * directions: with one, it is a wall that is somewhere else.
 */
function scaleError(seen: RoomView, rooms: readonly RoomView[], unscaled: number): number | null {
  const tried: { ratio: number; room: RoomView; pose: Pose; value: number }[] = [];
  for (const room of rooms) {
    for (const s of longest(seen)) {
      for (const p of longest(room)) {
        const ratio = s.length / p.length;
        const off = Math.abs(ratio - 1);
        if (off < RATIO.min || off > RATIO.max) continue;
        // With its right size, that face falls exactly on the other: a single place to try.
        const angle = Math.atan2(p.dir.y, p.dir.x) - Math.atan2(s.dir.y, s.dir.x);
        const pose = { angle, shift: sub(p.a, scale(spin(s.a, angle), 1 / ratio)) };
        const { value } = valueOf(resized(seen, 1 / ratio), room, pose, 2);
        tried.push({ ratio, room, pose, value });
      }
    }
  }
  let top: { value: number; candidate: Candidate; view: RoomView } | null = null;
  for (const { ratio, room, pose } of tried.sort((a, b) => b.value - a.value).slice(0, REFINED)) {
    const view = resized(seen, 1 / ratio);
    const candidate = refined(view, room, pose);
    if (candidate.value > (top?.value ?? unscaled + MARGIN)) {
      top = { value: candidate.value, candidate, view };
    }
  }
  if (!top || top.candidate.score < 0.8) return null;
  const { candidate, view } = top;
  const off: { dir: Point; ratio: number; sure: boolean }[] = [];
  view.sides.forEach((s, i) => {
    const real = seen.sides[i];
    if (!real) return;
    const [a, b] = [place(s.a, candidate.pose), place(s.b, candidate.pose)];
    for (const p of candidate.room.sides) {
      const face = facing(a, b, p, s.error);
      const error = together(s.error, p.error);
      if (!face || Math.abs(face.off) > error * SURE) continue;
      if (Math.abs(s.length - p.length) > error * SURE) continue;
      const wrong = Math.abs(real.length - p.length) / error;
      if (wrong > SAME) off.push({ dir: p.dir, ratio: real.length / p.length, sure: wrong > SURE });
    }
  });
  const crossed = off.some((p) => off.some((q) => Math.abs(dot(p.dir, q.dir)) < 0.7));
  if (!crossed || !off.some(({ sure }) => sure)) return null;
  return off.reduce((sum, { ratio }) => sum + ratio, 0) / off.length;
}

function resized(room: RoomView, k: number): RoomView {
  return {
    ...room,
    polygon: room.polygon.map((p) => scale(p, k)),
    sides: room.sides.map((side) => ({
      ...side,
      a: scale(side.a, k),
      b: scale(side.b, k),
      length: side.length * k,
    })),
    holes: room.holes.map((hole) => ({
      ...hole,
      center: scale(hole.center, k),
      width: hole.width * k,
    })),
    pieces: room.pieces.map((piece) => ({ ...piece, position: scale(piece.position, k) })),
  };
}
