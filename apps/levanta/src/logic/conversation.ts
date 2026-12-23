import type { Point3, ScaleReference } from "@arquiagent/scan-contract";
import {
  type Conflict,
  rankReferences,
  restoreVersion,
  ScaleError,
  type ScaleState,
  type ScaleVersion,
  toSurveyResult,
  updateScale,
} from "@arquiagent/scale-engine";
import { OTHER } from "../texts.ts";
import { type Element, longestWall } from "./elements.ts";
import { centimetres, fill, metres, phrase } from "./phrases.ts";
import type { Room, ScanResult } from "./room.ts";
import type { End } from "./view3d.ts";

export type Tool = "laser" | "tape" | "known";

/** One standard deviation of what the person writes, in millimetres. */
export const TOOL_ERROR_MM: Record<Tool, number> = {
  laser: 2,
  tape: 5,
  /** People remember in centimetres. */
  known: 10,
};
/** A common door. Its size is a guess, so whatever comes out of it is provisional. */
export const DOOR_MM = 800;
export const DOOR_ERROR_MM = 50;
/** The long side of a letter sheet, printed and cut by a machine. */
export const SHEET_MM = 279;
export const SHEET_ERROR_MM = 1;
/** How far the finger may be from the edge it meant, in points. */
const FINGER = 4;
/** Past this against the 3D, the app asks before using it. */
export const ODD_PART = 0.3;
/** Without a size to compare with, it asks when the longest wall of the room is not between these. */
const USUAL_WALL_MM = { least: 1_000, most: 20_000 };

/** A room whose 3D is ready. */
export type ReadyRoom = Room & { result: ScanResult };

export interface Settled {
  room: ReadyRoom;
  state: ScaleState;
}

/**
 * Works out the size with the room's references. It is also what runs on opening the app: with no
 * reference in use, the last version of the history does not count. References the engine rejects
 * give no size: the room still opens, and they can be taken away.
 */
export function settle(room: ReadyRoom, now: string): Settled {
  try {
    const { history, state } = updateScale(room.history, room.references, now);
    return { room: { ...room, history }, state };
  } catch (error) {
    if (!(error instanceof ScaleError)) throw error;
    return { room, state: { status: "none", scale: null } };
  }
}

/** The room in millimetres. null: with this size it is not a room that can exist. */
export function surveyOf(room: ReadyRoom, version: ScaleVersion) {
  try {
    return toSurveyResult(room.result.geometry, version, room.result.recognised);
  } catch (error) {
    if (error instanceof ScaleError) return null;
    throw error;
  }
}

/** What to save: only what the size is made of, over what the room is now. */
export const withSize = (now: Room, { result, references, history, pending }: ReadyRoom): Room =>
  now.result === result ? { ...now, references, history, pending } : now;

/**
 * What the engine warned about the shape. It goes before the size: a measure over a wrong outline is
 * worth nothing. `pending`: the person has not said yet that the shape is right.
 */
export function warningsOf({ result, shape_seen }: ReadyRoom) {
  const { warnings } = result.geometry;
  const isDoubt = ({ code }: (typeof warnings)[number]) => code === "ROOM_DOUBTFUL";
  const sorted = [...warnings.filter(isDoubt), ...warnings.filter((one) => !isDoubt(one))];
  return {
    doubtful: warnings.some(isDoubt),
    messages: [...new Set(sorted.map(({ message }) => message))],
    pending: warnings.length > 0 && !shape_seen,
  };
}

const samePoint = (p: Point3, q: Point3): boolean =>
  Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) <= 1e-6;

export const lengthOf = (a: Point3, b: Point3): number =>
  Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);

const lookAgain = (one: ScaleReference): ScaleReference => ({ ...one, status: "active" });

/** The same two points measured again replace what was there, and so does measuring `again` one. */
function put(room: ReadyRoom, one: Omit<ScaleReference, "id">, again?: string): ReadyRoom {
  const same = room.references.find(
    ({ a, b, kind }) =>
      kind !== "typical" &&
      ((samePoint(a, one.a) && samePoint(b, one.b)) ||
        (samePoint(a, one.b) && samePoint(b, one.a))),
  );
  // Not even the number of one that was taken away: the history still names it.
  const ever = [room.references, ...room.history.map(({ references }) => references)].flat();
  const last = Math.max(0, ...ever.map(({ id }) => Number(id.slice(1))));
  const id = again ?? same?.id ?? `r${last + 1}`;
  return {
    ...room,
    // Whatever was left for later is looked at again with the new measure.
    references: [
      ...room.references.filter((other) => other.id !== id && other.id !== same?.id).map(lookAgain),
      { ...one, id },
    ],
    pending: null,
  };
}

export interface Measure {
  element: Element;
  a: End;
  b: End;
  mm: number;
  tool: Tool;
  /** Points of the screen per scan unit when the ends were touched. */
  zoom: number;
  /** The reference that is being measured again, wherever its ends are now. */
  again?: string;
}

export function measured(
  room: ReadyRoom,
  { element, a, b, mm, tool, zoom, again }: Measure,
): ReadyRoom {
  const finger = [a, b].map(({ byHand }) => (byHand ? FINGER / zoom : 0));
  return put(
    room,
    {
      kind: tool,
      label: element.label,
      target: element.id,
      a: a.point,
      b: b.point,
      real_mm: mm,
      real_error_mm: TOOL_ERROR_MM[tool],
      scan_error: Math.max(1e-6, Math.hypot(element.sigma, ...finger)),
      status: "active",
    },
    again,
  );
}

/** Another number for the same two ends. */
export function measuredAgain(room: ReadyRoom, id: string, mm: number, tool: Tool): ReadyRoom {
  const before = room.references.find((one) => one.id === id);
  if (!before) return room;
  return put(
    room,
    { ...before, kind: tool, real_mm: mm, real_error_mm: TOOL_ERROR_MM[tool], status: "active" },
    id,
  );
}

export function withSheet(room: ReadyRoom): ReadyRoom {
  const { sheet } = room.result;
  if (!sheet) return room;
  return put(room, {
    kind: "marker_sheet",
    label: "la hoja carta",
    a: sheet.a,
    b: sheet.b,
    real_mm: SHEET_MM,
    real_error_mm: SHEET_ERROR_MM,
    scan_error: sheet.sigma,
    status: "active",
  });
}

export const doorOf = (elements: readonly Element[]): Element | undefined =>
  elements.find(({ label }) => label.startsWith("la puerta "));

/** Only when the person asks for it. */
export function withCommonDoor(room: ReadyRoom, door: Element): ReadyRoom {
  const { a, b } = door.longest;
  return {
    ...room,
    references: [
      ...room.references.filter(({ kind }) => kind !== "typical"),
      {
        id: "r0",
        kind: "typical",
        label: "la puerta",
        target: door.id,
        a,
        b,
        real_mm: DOOR_MM,
        real_error_mm: DOOR_ERROR_MM,
        scan_error: door.sigma,
        status: "active",
      },
    ],
  };
}

/** "Quitar una medida". Whatever was left for later is looked at again without it. */
export const without = (room: ReadyRoom, id: string): ReadyRoom => ({
  ...room,
  references: room.references.filter((one) => one.id !== id).map(lookAgain),
  pending: null,
});

/**
 * "Verlo después": the size stays exactly as it was. What made it goes on with the numbers it had,
 * also one that was measured again since, and the rest waits.
 */
export function leaveForLater(room: ReadyRoom, conflict: Conflict, now: string): Settled {
  const before = new Map(
    structuredCopy(room.history.at(-1)?.references ?? []).map((one) => [one.id, one]),
  );
  // When everything that made it was taken away, the oldest that is left starts over.
  const kept = room.references.some(({ id }) => before.has(id)) ? before : null;
  const references = room.references.map((one, i): ScaleReference => {
    const stays = kept ? kept.get(one.id) : i === 0 && one;
    return stays || { ...one, status: "proposed" };
  });
  return settle({ ...room, references, pending: conflict.ids }, now);
}

/** "Deshacer": back to the version before the last change, with its references. */
export function undo(room: ReadyRoom, before: ScaleVersion, now: string): Settled {
  const references = structuredCopy(before.references);
  const history = restoreVersion(room.history, before.number, now);
  return settle({ ...room, history, references, pending: null }, now);
}

const structuredCopy = (references: ScaleVersion["references"]): ScaleReference[] =>
  references.map(({ a, b, source, ...rest }) => ({
    ...rest,
    a: { ...a },
    b: { ...b },
    ...(source && { source: { ...source } }),
  }));

/** The version in use. null when no reference gives a possible size, whatever the history says. */
export function inUse({ room, state }: Settled): ScaleVersion | null {
  const last = state.status === "none" || state.scale === null ? undefined : room.history.at(-1);
  return last && surveyOf(room, last) ? last : null;
}

export interface WallSize {
  mm: number;
  error_mm: number;
  /** Somebody measured it from corner to corner: it is written without "≈". */
  verified: boolean;
}

/** Every wall. One that was measured says what was measured, not what the scale gives. */
export function wallSizes(room: ReadyRoom, version: ScaleVersion): Map<string, WallSize> {
  const { corners, walls } = room.result.geometry;
  const muros = surveyOf(room, version)?.muros;
  return new Map(
    walls.map(({ id }, i): [string, WallSize] => {
      const measured = muros?.[i];
      if (measured?.con !== undefined) {
        const error_mm = TOOL_ERROR_MM[measured.con === "laser" ? "laser" : "tape"];
        return [id, { mm: measured.mm, error_mm, verified: true }];
      }
      const [from, to] = [corners[i], corners[(i + 1) % corners.length]] as [Corner, Corner];
      const mm = Math.hypot(to.x - from.x, to.y - from.y) * version.mm_per_unit;
      return [id, { mm, error_mm: mm * version.rel_error, verified: false }];
    }),
  );
}
type Corner = ScanResult["geometry"]["corners"][number];

/** Its longest wall with a version of the scale: what the app always talks about. */
export function sizeOf(room: ReadyRoom, elements: readonly Element[], version: ScaleVersion) {
  const wall = longestWall(elements);
  return { wall, ...(wallSizes(room, version).get(wall.id) as WallSize) };
}

export interface Seal {
  type: "none" | "provisional" | "in_use";
  text: string;
}

/** How the size is. A provisional one is always said (AC-D8). */
export function sealOf(version: ScaleVersion | null): Seal {
  if (!version) return { type: "none", text: phrase("sello.sin") };
  if (version.provisional) return { type: "provisional", text: phrase("sello.provisional") };
  const main = version.references[0] as ScaleReference;
  return {
    type: "in_use",
    text: phrase("sello.uso", { referencia: main.label, largo_ref: metres(main.real_mm) }),
  };
}

/** What the app says with a size in use. */
export function sayInUse(
  room: ReadyRoom,
  elements: readonly Element[],
  version: ScaleVersion,
): string {
  const { wall, mm, error_mm } = sizeOf(room, elements, version);
  const [main, second, ...rest] = version.references as [ScaleReference, ...ScaleReference[]];
  const gaps = { muro: wall.label, largo: metres(mm), error: centimetres(error_mm) };
  if (version.provisional) {
    return phrase("provisional.voz", { ...gaps, largo_ref: metres(main.real_mm) });
  }
  if (!second) return phrase("tamano.uso", { ...gaps, referencia: main.label });
  return phrase("tamano.uso_varias", {
    ...gaps,
    referencia: main.label,
    otra: rest.length > 0 ? `${rest.length + 1} medidas más` : second.label,
  });
}

/** What the app says right after a new measure, against the version from before. */
export function sayChanged(
  room: ReadyRoom,
  elements: readonly Element[],
  before: ScaleVersion,
  now: ScaleVersion,
  label: string,
): string {
  const [old, fresh] = [sizeOf(room, elements, before), sizeOf(room, elements, now)];
  const [error_antes, error] = [centimetres(old.error_mm), centimetres(fresh.error_mm)];
  // Measuring again with something worse does not lower the error, and it is not said that it did.
  if (error >= error_antes) return sayInUse(room, elements, now);
  const gaps = { muro: fresh.wall.label, largo: metres(fresh.mm), error_antes, error };
  return Math.abs(fresh.mm - old.mm) < 10
    ? phrase("cambio.igual", gaps)
    : phrase("cambio.voz", { ...gaps, referencia: label, antes: metres(old.mm) });
}

export interface Clash {
  /** The two references, in the order they are offered to be measured again. */
  both: [ScaleReference, ScaleReference];
  /** The one to look at first. null: nothing says which one is wrong, so none is blamed. */
  suspect: string | null;
  text: string;
}

export function clashOf(room: ReadyRoom, elements: readonly Element[], conflict: Conflict): Clash {
  const [one, other] = conflict.ids.map((id) =>
    room.references.find((reference) => reference.id === id),
  ) as [ScaleReference, ScaleReference];
  // The phrase reads better when the second one is the long wall; if none is, the newest.
  const wall = longestWall(elements).id;
  const last = room.references.at(-1)?.id;
  const swap = one.target === wall || (other.target !== wall && one.id === last);
  const [first, second] = swap ? [other, one] : [one, other];
  const would = (first.real_mm / lengthOf(first.a, first.b)) * lengthOf(second.a, second.b);
  const suspect = conflict.sure ? conflict.measure_again : null;
  return {
    both: suspect === first.id ? [first, second] : [second, first],
    suspect,
    text: phrase("choque.texto", {
      referencia: first.label,
      largo_ref: metres(first.real_mm),
      muro: second.label,
      largo: metres(would),
      anotado: metres(second.real_mm),
    }),
  };
}

export type Option =
  | { type: "element"; element: Element }
  | { type: "pick"; what: Element["kind"] }
  | { type: "sheet" };

const OFFERED = 3;

/** What to offer when the person has a measure, the most useful first: the engine decides. */
export function optionsOf(room: ReadyRoom, elements: readonly Element[]): Option[] {
  const used = new Set(
    room.references.filter(({ status }) => status === "active").map(({ target }) => target),
  );
  const mmPerUnit = room.history.at(-1)?.mm_per_unit ?? 1_000;
  const candidates = [
    longestWall(elements),
    ...elements.filter(({ kind }) => kind === "box"),
  ].filter(({ id }) => !used.has(id));
  const { ranked } = rankReferences(
    room.result.geometry,
    candidates.map(({ id, label, longest, sigma }) => ({
      id,
      kind: "known",
      label,
      a: longest.a,
      b: longest.b,
      real_mm: Math.min(100_000, Math.max(10, longest.length * mmPerUnit)),
      real_error_mm: TOOL_ERROR_MM.known,
      scan_error: sigma,
      status: "proposed",
    })),
  );
  const has = (kind: Element["kind"]) => elements.some((element) => element.kind === kind);
  return [
    ...ranked.slice(0, OFFERED).flatMap(({ id }): Option[] => {
      const element = candidates.find((candidate) => candidate.id === id);
      return element ? [{ type: "element", element }] : [];
    }),
    { type: "pick", what: "wall" },
    ...(has("opening") ? [{ type: "pick", what: "opening" } as const] : []),
    ...(room.result.sheet ? [{ type: "sheet" } as const] : []),
    ...(has("box") ? [{ type: "pick", what: "box" } as const] : []),
  ];
}

/** How long the 3D says it is between two points. null: it has no size yet. */
export const expectedMm = (version: ScaleVersion | null, a: Point3, b: Point3): number | null =>
  version && lengthOf(a, b) * version.mm_per_unit;

export const isOdd = (mm: number, expected: number | null): boolean =>
  expected !== null && Math.abs(mm / expected - 1) > ODD_PART;

export interface Doubt {
  text: string;
  /** false: with it the room could not exist, so it is not used even if the person insists. */
  possible: boolean;
}

/**
 * What to say before using the newest measure of `next`; null: nothing. It is judged by itself, so
 * that it is still a possible size when the others are taken away.
 */
export function doubtOf(
  next: ReadyRoom,
  elements: readonly Element[],
  version: ScaleVersion | null,
): Doubt | null {
  const one = next.references.at(-1);
  if (!one) return null;
  const { a, b, real_mm } = one;
  const wall = (longestWall(elements).longest.length * real_mm) / lengthOf(a, b);
  const gaps = { largo: metres(real_mm), muro: metres(wall) };
  const alone = settle({ ...next, references: [one], history: [] }, FIRST_DAY);
  if (!inUse(alone)) return { possible: false, text: fill(OTHER.medida_imposible, gaps) };
  const expected = expectedMm(version, a, b);
  if (expected !== null) {
    return isOdd(real_mm, expected)
      ? {
          possible: true,
          text: phrase("escribir.raro", { largo: gaps.largo, antes: metres(expected) }),
        }
      : null;
  }
  const usual = wall >= USUAL_WALL_MM.least && wall <= USUAL_WALL_MM.most;
  return usual ? null : { possible: true, text: fill(OTHER.medida_rara, gaps) };
}
/** Any date does: that version is thrown away. */
const FIRST_DAY = "2026-01-01T00:00:00.000Z";
