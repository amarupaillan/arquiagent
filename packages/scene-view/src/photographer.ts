import { roomy, type Vec } from "./orbit.ts";

/**
 * Where a photographer of interiors would stand. Pure numbers, in glTF axes and metres (y up).
 * The camera is level and at eye height, so the walls come out straight.
 */
export const EYE = 1.5;

/** Millimetres of a full-frame camera. Under 24 a kitchen looks stretched. */
export const LENSES = [24, 28, 35] as const;
export type Lens = (typeof LENSES)[number];

/**
 * The lens moves down inside the camera, not the camera: more counter, less ceiling, straight walls.
 * Part of the height of the picture that everything goes up.
 */
export const SHIFT = 0.07;

/** Vertical angle, degrees. The 36 mm of the frame go along the longer side of the picture. */
export function fovOf(lens: number, aspect: number): number {
  const half = aspect >= 1 ? 18 / aspect : 18;
  return (2 * Math.atan(half / lens) * 180) / Math.PI;
}

export interface Room {
  readonly name: string;
  readonly floor: number;
  readonly height: number;
  readonly outline: readonly { readonly x: number; readonly z: number }[];
}

/** What stands in a room. */
export interface Thing {
  readonly min: Vec;
  readonly max: Vec;
}

export interface Shot {
  readonly name: string;
  readonly lens: Lens;
  readonly position: Vec;
  readonly target: Vec;
}

interface Spot {
  readonly x: number;
  readonly z: number;
}

const STEP = 0.25;
/** Distance to a wall or a piece: a person with a tripod. */
const ELBOW = 0.35;
/** Rooms with views of their own. More would not fit in the screen. */
const MOST_ROOMS = 3;

/** The biggest room comes first, with three views; the others have one each. */
export function shotsOf(rooms: readonly Room[], things: readonly Thing[]): Shot[] {
  const named = rooms.length > 1;
  return rooms.slice(0, MOST_ROOMS).flatMap((room, i): Shot[] => {
    const inside = things.filter((t) => within(middle(t), room.outline));
    const spots = freeSpots(room, inside);
    const eye = room.floor + Math.min(EYE, room.height * 0.7);
    const shot = (name: string, lens: Lens, from: Spot, to: Spot): Shot => ({
      name,
      lens,
      position: { x: from.x, y: eye, z: from.z },
      target: { x: to.x, y: eye, z: to.z },
    });
    const wide = best(spots, room, inside, eye, 24);
    if (wide === undefined) return [];
    const first = shot(named ? room.name : "Vista general", 24, wide.from, wide.to);
    if (i > 0) return [first];

    const far = spots.filter(
      (s) =>
        Math.hypot(s.x - wide.from.x, s.z - wide.from.z) > 1.5 &&
        turnBetween(wide.from, wide.to, s, centre(room, inside)) > Math.PI / 3,
    );
    const other = best(far, room, inside, eye, 24);
    const near = closer(spots, room, inside, eye);
    return [
      first,
      ...(other
        ? [
            shot(
              named ? `${room.name}, desde el otro lado` : "Desde el otro lado",
              24,
              other.from,
              other.to,
            ),
          ]
        : []),
      ...(near
        ? [shot(named ? `${room.name}, más cerca` : "Más cerca", 35, near.from, near.to)]
        : []),
    ];
  });
}

/** Where a person fits. In a room full of things, anywhere away from the walls. */
function freeSpots(room: Room, things: readonly Thing[]): Spot[] {
  const xs = room.outline.map((p) => p.x);
  const zs = room.outline.map((p) => p.z);
  const [x0, z0] = [Math.min(...xs), Math.min(...zs)];
  const across = Math.ceil((Math.max(...xs) - x0) / STEP);
  const along = Math.ceil((Math.max(...zs) - z0) / STEP);
  const all: Spot[] = [];
  for (let i = 0; i <= across; i += 1) {
    for (let j = 0; j <= along; j += 1) {
      const spot = { x: x0 + i * STEP, z: z0 + j * STEP };
      if (roomy(spot, room.outline, ELBOW)) all.push(spot);
    }
  }
  const free = all.filter((s) => things.every((t) => apart(s, t) > ELBOW));
  if (free.length > 0) return free;
  return all.length > 0 ? all : [average(room.outline)];
}

interface Look {
  readonly from: Spot;
  readonly to: Spot;
}

/** The spot from which most of the room and of its things fits in the picture, with nothing in front. */
function best(
  spots: readonly Spot[],
  room: Room,
  things: readonly Thing[],
  eye: number,
  lens: Lens,
): Look | undefined {
  const to = centre(room, things);
  const half = Math.atan(18 / lens) * 0.95;
  const tall = things.filter((t) => t.max.y > eye);
  let top: { look: Look; score: number } | undefined;
  for (const from of spots) {
    const away = Math.hypot(to.x - from.x, to.z - from.z);
    if (away < 0.5) continue;
    const seen = (p: Spot): boolean =>
      turnBetween(from, to, from, p) < half && !tall.some((t) => blocks(from, p, t));
    const pieces = things.map(middle).filter(seen).length / Math.max(1, things.length);
    const corners = room.outline.filter((p) => seen(p)).length / room.outline.length;
    // Something tall beside the camera fills the picture.
    const crowd = tall.some((t) => apart(from, t) < 0.8) ? 0.3 : 0;
    const score = pieces * 2 + corners + Math.min(away, 5) * 0.12 - crowd;
    // A tie goes to the view towards the top of the plan, as it is read.
    if (
      top === undefined ||
      score > top.score + 1e-6 ||
      (score > top.score - 1e-6 && from.z > top.look.from.z)
    ) {
      top = { look: { from, to }, score };
    }
  }
  return top?.look;
}

/** Two or three metres in front of the biggest thing, a little to one side. */
function closer(
  spots: readonly Spot[],
  room: Room,
  things: readonly Thing[],
  eye: number,
): Look | undefined {
  const size = (t: Thing): number =>
    (t.max.x - t.min.x) * (t.max.z - t.min.z) * Math.min(t.max.y - t.min.y, 1.2);
  const main = [...things].filter((t) => t.min.y < eye).sort((a, b) => size(b) - size(a))[0];
  if (main === undefined) return undefined;
  const to = middle(main);
  const others = things.filter((t) => t !== main && t.max.y > eye);
  const fit = (s: Spot): number => {
    const d = Math.hypot(s.x - to.x, s.z - to.z);
    const walls = others.some((t) => blocks(s, to, t)) ? 3 : 0;
    // Straight in front is flat: a photographer looks from about 30° to one side.
    const long = main.max.x - main.min.x >= main.max.z - main.min.z;
    const side = Math.atan2(
      Math.abs(long ? s.x - to.x : s.z - to.z),
      Math.abs(long ? s.z - to.z : s.x - to.x),
    );
    return Math.abs(d - 2.6) + Math.abs(side - 0.55) + walls;
  };
  const from = [...spots].sort((a, b) => fit(a) - fit(b))[0];
  return from === undefined || Math.hypot(from.x - to.x, from.z - to.z) < 0.6
    ? undefined
    : { from, to };
}

const middle = (t: Thing): Spot => ({ x: (t.min.x + t.max.x) / 2, z: (t.min.z + t.max.z) / 2 });

const average = (points: readonly Spot[]): Spot => ({
  x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
  z: points.reduce((sum, p) => sum + p.z, 0) / points.length,
});

/** What the picture is about: the things, held towards the middle of the room. */
function centre(room: Room, things: readonly Thing[]): Spot {
  const hall = average(room.outline);
  if (things.length === 0) return hall;
  const pieces = average(things.map(middle));
  return { x: (hall.x + pieces.x) / 2, z: (hall.z + pieces.z) / 2 };
}

/** Angle between looking from `a` to `b` and looking from `c` to `d`, 0 to π. */
function turnBetween(a: Spot, b: Spot, c: Spot, d: Spot): number {
  const turn = Math.atan2(b.x - a.x, b.z - a.z) - Math.atan2(d.x - c.x, d.z - c.z);
  return Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
}

const apart = (s: Spot, t: Thing): number =>
  Math.hypot(Math.max(t.min.x - s.x, 0, s.x - t.max.x), Math.max(t.min.z - s.z, 0, s.z - t.max.z));

/** Is a thing between the two points? Its own middle does not count. */
function blocks(from: Spot, to: Spot, t: Thing): boolean {
  if (apart(to, t) === 0) return false;
  return [0.15, 0.3, 0.45, 0.6, 0.75, 0.9].some(
    (k) => apart({ x: from.x + (to.x - from.x) * k, z: from.z + (to.z - from.z) * k }, t) === 0,
  );
}

const within = (p: Spot, outline: readonly Spot[]): boolean => roomy(p, outline, 0);
