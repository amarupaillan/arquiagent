/** Starting points, not proven in a real kitchen yet. */
export const SIDES = 12;
export const MIN_PHOTOS = 60;
export const MAX_PHOTOS = 150;
/** How far below the horizon the camera looks: from here it is a photo of the floor. */
const FLOOR_FROM = 25;
const FLOOR_TO = 80;
/** Higher than this it is a photo of the ceiling. */
const WALL_FROM = -30;

/** Where a photo looked. `heading` is null when the phone could not tell. */
export interface Look {
  /** Which turn it belongs to: headings of two turns do not compare. */
  turn: number;
  heading: number | null;
  below: number;
}

export interface Coverage {
  walls: ReadonlySet<number>;
  floor: ReadonlySet<number>;
}

const degrees = 360 / SIDES;
export const sideOf = (heading: number): number =>
  ((Math.round(heading / degrees) % SIDES) + SIDES) % SIDES;

function coverageOfTurn(looks: readonly Look[], turn: number): Coverage {
  const walls = new Set<number>();
  const floor = new Set<number>();
  for (const look of looks) {
    if (look.turn !== turn || look.heading === null) continue;
    if (look.below >= FLOOR_FROM && look.below <= FLOOR_TO) floor.add(sideOf(look.heading));
    else if (look.below >= WALL_FROM && look.below < FLOOR_FROM) walls.add(sideOf(look.heading));
  }
  return { walls, floor };
}

/**
 * The turn in progress, or an earlier one that was already complete. Sides of different turns are
 * never added up: after closing the app nobody knows which side is which.
 */
export function coverage(looks: readonly Look[], turn: number): Coverage {
  for (const one of new Set(looks.map((look) => look.turn))) {
    const seen = coverageOfTurn(looks, one);
    if (seen.walls.size === SIDES && seen.floor.size === SIDES) return seen;
  }
  return coverageOfTurn(looks, turn);
}

export type Side = "a la derecha" | "a la izquierda" | "detrás de ti";

export type Missing =
  | {
      what: "walls" | "floor";
      /** Up to three in a row, the nearest ones. */ sides: number[];
      side: Side;
    }
  | { what: "corners" }
  | { what: "nothing" };

/** Degrees to the right of where the person looks, from -180 to 180. */
const relative = (side: number, heading: number): number =>
  ((((side * degrees - heading) % 360) + 540) % 360) - 180;

function nearest(done: ReadonlySet<number>, heading: number): { sides: number[]; side: Side } {
  const missing = [...Array(SIDES).keys()].filter((side) => !done.has(side));
  const first = missing.reduce((best, side) =>
    Math.abs(relative(side, heading)) < Math.abs(relative(best, heading)) ? side : best,
  );
  const step = relative(first, heading) < 0 ? -1 : 1;
  const sides = [first];
  while (sides.length < 3) {
    const next = (((sides.at(-1) as number) + step + SIDES) % SIDES) as number;
    if (done.has(next) || sides.includes(next)) break;
    sides.push(next);
  }
  const middle = relative(sides[Math.floor((sides.length - 1) / 2)] as number, heading);
  return {
    sides,
    side: Math.abs(middle) >= 120 ? "detrás de ti" : middle < 0 ? "a la izquierda" : "a la derecha",
  };
}

/** What is missing, one thing at a time: a side without walls, one without floor, then corners. */
export function missing(looks: readonly Look[], turn: number, heading: number | null): Missing {
  // Without a gyroscope there is no turn to complete, and none is made up.
  if (heading === null) return { what: "corners" };
  const { walls, floor } = coverage(looks, turn);
  if (walls.size < SIDES) return { what: "walls", ...nearest(walls, heading) };
  if (floor.size < SIDES) return { what: "floor", ...nearest(floor, heading) };
  return { what: looks.length < MIN_PHOTOS ? "corners" : "nothing" };
}
