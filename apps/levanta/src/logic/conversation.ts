import type { Point3, ScaleReference } from "@arquiagent/scan-contract";
import {
  type Conflict,
  rankReferences,
  restoreVersion,
  type ScaleState,
  type ScaleVersion,
  toSurveyResult,
  updateScale,
} from "@arquiagent/scale-engine";
import { type Element, longestWall } from "./elements.ts";
import { centimetres, metres, phrase } from "./phrases.ts";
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

/** A room whose 3D is ready. */
export type ReadyRoom = Room & { result: ScanResult };

export interface Settled {
  room: ReadyRoom;
  state: ScaleState;
}

/**
 * Works out the size with the room's references. It is also what runs on opening the app: with no
 * reference in use, the last version of the history does not count.
 */
export function settle(room: ReadyRoom, now: string): Settled {
  const { history, state } = updateScale(room.history, room.references, now);
  return { room: { ...room, history }, state };
}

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

/** The same two points measured again replace what was there, and so does measuring `again` one. */
function put(room: ReadyRoom, one: Omit<ScaleReference, "id">, again?: string): ReadyRoom {
  const same = room.references.find(
    ({ a, b, kind }) =>
      kind !== "typical" &&
      ((samePoint(a, one.a) && samePoint(b, one.b)) ||
        (samePoint(a, one.b) && samePoint(b, one.a))),
  );
  const last = Math.max(0, ...room.references.map(({ id }) => Number(id.slice(1))));
  const id = again ?? same?.id ?? `r${last + 1}`;
  return {
    ...room,
    // Whatever was left for later is looked at again with the new measure.
    references: [
      ...room.references
        .filter((other) => other.id !== id && other.id !== same?.id)
        .map((other) =>
          other.status === "proposed" ? { ...other, status: "active" as const } : other,
        ),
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

/** "Verlo después": the newest one waits, and the size stays as it was. */
export function leaveForLater(room: ReadyRoom, conflict: Conflict, now: string): Settled {
  let next: ReadyRoom = { ...room, pending: conflict.ids };
  for (;;) {
    const settled = settle(next, now);
    const newest = next.references.findLast(({ status }) => status === "active");
    if (settled.state.status !== "conflict" || !newest) return settled;
    next = {
      ...next,
      references: next.references.map((one) =>
        one.id === newest.id ? { ...one, status: "proposed" } : one,
      ),
    };
  }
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

/** The version in use. null when no reference gives a size, whatever the history says. */
export function inUse({ room, state }: Settled): ScaleVersion | null {
  return state.status === "none" || state.scale === null ? null : (room.history.at(-1) ?? null);
}

/** Its longest wall with a version of the scale: what the app always talks about. */
export function sizeOf(elements: readonly Element[], version: ScaleVersion) {
  const wall = longestWall(elements);
  const mm = wall.longest.length * version.mm_per_unit;
  return { wall, mm, error_mm: mm * version.rel_error };
}

/** Walls that somebody measured from corner to corner: they are written without "≈". */
export function verifiedWalls(room: ReadyRoom, version: ScaleVersion): Set<string> {
  const { muros } = toSurveyResult(room.result.geometry, version);
  return new Set(
    room.result.geometry.walls.filter((_, i) => muros[i]?.con !== undefined).map(({ id }) => id),
  );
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
export function sayInUse(elements: readonly Element[], version: ScaleVersion): string {
  const { wall, mm, error_mm } = sizeOf(elements, version);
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
  elements: readonly Element[],
  before: ScaleVersion,
  now: ScaleVersion,
  label: string,
): string {
  const [old, fresh] = [sizeOf(elements, before), sizeOf(elements, now)];
  const [error_antes, error] = [centimetres(old.error_mm), centimetres(fresh.error_mm)];
  // Measuring again with something worse does not lower the error, and it is not said that it did.
  if (error >= error_antes) return sayInUse(elements, now);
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
