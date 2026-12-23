import type { Vec3 } from "@arquiagent/scene-core";
import type { Answer, Template } from "./answer.ts";
import { covers } from "./cover.ts";
import { cornersOf, fromLocal, hitFloor, hitWall, rayOf, toLocal } from "./room.ts";
import type { Room, RoomBox } from "./room.ts";
import { shorten } from "./text.ts";
import { parseSpecial, type Special, SpecialRejected } from "./special.ts";

/** Most equipment that `SurveyResultV2` takes. */
const MAX_PIECES = 200;
/** How far a piece made of several boxes may go outside them, towards each side of a box, mm. */
export const JOIN_SLACK_MM = 100;
/** Boxes turned more than this from each other are not one thing, degrees. */
const JOIN_TURN = 5;
/** The thinnest slice of a box, as a share of it. */
const THINNEST = 0.05;
/** The model puts a cut by eye: one standard deviation, as a share of the box that was cut. */
export const CUT_ERROR = 0.1;
/** Same for a mark that it points at in a photo, mm. */
export const MARK_ERROR_MM = 150;
/** Two marks of the same kind closer than this are the same one, mm. */
const SAME_MARK_MM = 150;

export interface Equipment {
  readonly id: string;
  readonly bultos: readonly string[];
  readonly nombre: string;
  readonly plantilla: Template;
  readonly box: RoomBox;
  readonly special: Special | null;
  /** Bowls of a sink. null: as many as fit its width. */
  readonly tazas: number | null;
}

export interface Installation {
  readonly id: string;
  readonly tipo: Answer["instalaciones"][number]["tipo"];
  readonly point: Vec3;
  /** Index of the wall it is on. null: the floor. */
  readonly wall: number | null;
}

export interface Opening {
  readonly id: string;
  readonly tipo: "puerta" | "ventana" | "paso";
  readonly bisagra: "izquierda" | "derecha";
}

/** Something in the answer that cannot be. */
export interface Fault {
  /** What has to be answered again: box and opening ids, or `instalaciones/<n>`. */
  readonly about: readonly string[];
  /** Spanish: the model reads it to correct, and the person if it was never corrected. */
  readonly message: string;
}

export interface Resolved {
  readonly equipment: readonly Equipment[];
  readonly installations: readonly Installation[];
  readonly openings: readonly Opening[];
  readonly faults: readonly Fault[];
}

export const UNNAMED = "volumen sin identificar";

/** Text of the model shown in one line and short. */
const show = (text: string): string =>
  `«${shorten(text.normalize("NFC").replace(/[^\p{L}\p{N} /_-]/gu, ""), 50)}»`;

/** `b2/1` is a piece of `b2`. Ids of the scan never have a slash. */
export const boxOf = (ref: string): string => ref.split("/")[0] ?? ref;

/**
 * From what the model named to what is built. Every wall, opening and box of the scan comes out,
 * whatever the answer says: a box that nobody named, or named wrong, is a plain volume.
 *
 * `k` is how much the scale changed since the answer was given, so that what was accepted then is
 * still accepted.
 */
export function resolve(answer: Answer, room: Room, k = 1): Resolved {
  const faults: Fault[] = [];
  const pieces = split(answer, room, faults);
  const { marks, faults: wrong } = installations(answer, room);
  return {
    openings: openings(answer, room, faults),
    equipment: equipment(answer, pieces, k, faults),
    installations: marks,
    faults: [...faults, ...wrong],
  };
}

function openings(answer: Answer, room: Room, faults: Fault[]): Opening[] {
  const named = new Map<string, Answer["vanos"][number]>();
  const known = new Set(room.openings.map((o) => o.id));
  for (const opening of answer.vanos) {
    if (!known.has(opening.id)) {
      faults.push({ about: [opening.id], message: `No existe un vano ${show(opening.id)}.` });
    } else if (!named.has(opening.id)) named.set(opening.id, opening);
  }
  return room.openings.map(({ id, hint }) => {
    const said = named.get(id);
    if (said) return { id, tipo: said.tipo, bisagra: said.bisagra };
    faults.push({ about: [id], message: `Falta decir qué es el vano ${id}.` });
    const guess = hint === "door" ? "puerta" : hint === "window" ? "ventana" : "paso";
    return { id, tipo: guess, bisagra: "izquierda" };
  });
}

function split(answer: Answer, room: Room, faults: Fault[]): Map<string, RoomBox> {
  const pieces = new Map(room.boxes.map((box) => [box.id, box]));
  const done = new Set<string>();
  for (const { bulto, lado, cortes } of answer.partir) {
    const box = pieces.get(bulto);
    if (!box) {
      const again = done.has(bulto);
      faults.push({
        about: [bulto],
        message: again
          ? `El bulto ${bulto} se parte dos veces.`
          : `No existe un bulto ${show(bulto)} que partir.`,
      });
      continue;
    }
    const marks = [0, ...cortes, 1];
    if (marks.some((m, i) => i > 0 && m - (marks[i - 1] ?? 0) < THINNEST)) {
      faults.push({
        about: [bulto],
        message: `Los cortes de ${bulto} van de menor a mayor, entre 0 y 1, y dejan pedazos de al menos ${THINNEST}.`,
      });
      continue;
    }
    if (pieces.size + cortes.length > MAX_PIECES) {
      faults.push({
        about: [bulto],
        message: `El bulto ${bulto} no se partió: quedarían más de ${MAX_PIECES} piezas.`,
      });
      continue;
    }
    pieces.delete(bulto);
    done.add(bulto);
    for (const [i, to] of marks.slice(1).entries()) {
      const from = marks[i] ?? 0;
      const id = `${bulto}/${i + 1}`;
      pieces.set(id, { ...slice(box, lado, from, to), id });
    }
  }
  return pieces;
}

function slice(box: RoomBox, side: "ancho" | "alto", from: number, to: number): RoomBox {
  if (side === "alto") {
    const off = box.height * CUT_ERROR;
    return {
      ...box,
      center: { ...box.center, z: box.center.z + box.height * from },
      height: box.height * (to - from),
      error: {
        ...box.error,
        height: Math.hypot(box.error.height, off),
        base: from === 0 ? box.error.base : Math.hypot(box.error.base, off),
      },
    };
  }
  return {
    ...box,
    center: fromLocal(box, { x: box.width * ((from + to) / 2 - 0.5), y: 0, z: 0 }),
    width: box.width * (to - from),
    error: { ...box.error, width: Math.hypot(box.error.width, box.width * CUT_ERROR) },
  };
}

function equipment(
  answer: Answer,
  pieces: ReadonlyMap<string, RoomBox>,
  k: number,
  faults: Fault[],
): Equipment[] {
  const used = new Set<string>();
  const found: Omit<Equipment, "id">[] = [];
  for (const { bultos, plantilla, nombre, especial, tazas = null } of answer.equipos) {
    const label = show(nombre);
    const missing = bultos.filter((id) => !pieces.has(id));
    const about = bultos.map(boxOf);
    if (missing.length > 0) {
      const which = missing.map(show).join(", ");
      faults.push({ about, message: `${label} nombra un bulto que no existe: ${which}.` });
      continue;
    }
    if (bultos.some((id, i) => used.has(id) || bultos.indexOf(id) !== i)) {
      faults.push({ about, message: `${label} usa un bulto que ya está en otra pieza.` });
      continue;
    }
    const box = join(
      bultos.flatMap((id) => pieces.get(id) ?? []),
      JOIN_SLACK_MM * k,
    );
    if (!box) {
      faults.push({
        about,
        message: `${label} junta ${bultos.join(", ")}, que no forman un solo volumen.`,
      });
      continue;
    }
    for (const id of bultos) used.add(id);
    let special: Special | null = null;
    let template = plantilla;
    if (especial !== undefined) {
      try {
        special = parseSpecial(especial);
      } catch (error) {
        if (!(error instanceof SpecialRejected)) throw error;
        template = "generico";
        faults.push({ about, message: `La pieza especial de ${label}: ${error.message}.` });
      }
    }
    found.push({ bultos, nombre: nameOf(nombre), plantilla: template, box, special, tazas });
  }
  for (const [id, box] of pieces) {
    if (used.has(id)) continue;
    // Named wrong a moment ago: once is enough.
    if (!faults.some((f) => f.about.includes(boxOf(id)))) {
      faults.push({ about: [boxOf(id)], message: `Falta decir qué es el bulto ${id}.` });
    }
    found.push({
      bultos: [id],
      nombre: UNNAMED,
      plantilla: "generico",
      box,
      special: null,
      tazas: null,
    });
  }
  return found.map((piece, i) => ({ ...piece, id: `e${i + 1}` }));
}

/** A name is shown to people: letters, numbers and little else, so that it cannot be a link. */
function nameOf(text: string): string {
  const clean = text
    .normalize("NFC")
    .replace(/[^\p{L}\p{N} ,()'-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return shorten(clean, 60).trim() || UNNAMED;
}

type Range = readonly [number, number];

/** From the lowest to the highest value. */
const spread = (values: readonly number[]): Range => [Math.min(...values), Math.max(...values)];

/**
 * The box around several, in the frame of the first. null when it takes in space that belongs to
 * none of them.
 */
function join(boxes: readonly RoomBox[], slack: number): RoomBox | null {
  const [first] = boxes;
  if (!first || boxes.length === 1) return first ?? null;
  const quarters = boxes.map(({ angle }) => Math.round((angle - first.angle) / 90));
  const straight = boxes.every(
    ({ angle }, i) => Math.abs(angle - first.angle - (quarters[i] ?? 0) * 90) <= JOIN_TURN,
  );
  if (!straight) return null;
  const around = (list: readonly RoomBox[]) => {
    const corners = list.flatMap(cornersOf).map((p) => toLocal(first, p));
    const [x, y, z] = (["x", "y", "z"] as const).map((axis) => spread(corners.map((p) => p[axis])));
    return [x, y, z] as [Range, Range, Range];
  };
  const [x, y, z] = around(boxes);
  if (!covered([x, y, z], boxes, first, slack)) return null;
  // The same boxes put straight: what they take up less than now was added by turning them.
  const square = around(
    boxes.map((box, i) => ({ ...box, angle: first.angle + (quarters[i] ?? 0) * 90 })),
  );
  const added = (now: Range, before: Range) =>
    Math.max(0, now[1] - now[0] - (before[1] - before[0]));
  const most = (side: keyof RoomBox["error"]) => Math.max(...boxes.map((b) => b.error[side]));
  return {
    id: first.id,
    center: fromLocal(first, { x: (x[0] + x[1]) / 2, y: (y[0] + y[1]) / 2, z: z[0] }),
    width: x[1] - x[0],
    depth: y[1] - y[0],
    height: z[1] - z[0],
    angle: first.angle,
    error: {
      width: Math.hypot(most("width"), added(x, square[0])),
      depth: Math.hypot(most("depth"), added(y, square[1])),
      height: most("height"),
      base: most("base"),
    },
  };
}

/** Every bit of `whole` is in one of the boxes as they were scanned, each one grown by `slack`. */
function covered(
  [x, y, z]: readonly [Range, Range, Range],
  boxes: readonly RoomBox[],
  frame: RoomBox,
  slack: number,
): boolean {
  const grown = boxes.map((box) => {
    const big = { ...box, width: box.width + 2 * slack, depth: box.depth + 2 * slack };
    const from = box.center.z - frame.center.z;
    return {
      z: [from - slack, from + box.height + slack] as const,
      base: cornersOf(big)
        .slice(0, 4)
        .map((p) => toLocal(frame, p)),
    };
  });
  const base = [
    { x: x[0], y: y[0] },
    { x: x[1], y: y[0] },
    { x: x[1], y: y[1] },
    { x: x[0], y: y[1] },
  ];
  // Between one of these heights and the next, the same boxes are there.
  const heights = [...z, ...grown.flatMap((g) => g.z)]
    .filter((h) => h >= z[0] && h <= z[1])
    .sort((a, b) => a - b);
  return heights.slice(1).every((to, i) => {
    const from = heights[i] ?? to;
    if (to - from < 0.01) return true;
    const middle = (from + to) / 2;
    const there = grown.filter((g) => g.z[0] <= middle && middle <= g.z[1]);
    return covers(
      there.map((g) => g.base),
      base,
    );
  });
}

function installations(answer: Answer, room: Room): { marks: Installation[]; faults: Fault[] } {
  const faults: Fault[] = [];
  const marks: Installation[] = [];
  for (const [i, { tipo, en, foto, u, v }] of answer.instalaciones.entries()) {
    const wrong = (why: string) =>
      faults.push({ about: [`instalaciones/${i}`], message: `Instalación ${tipo}: ${why}.` });
    const photo = room.photos.find((p) => p.key && p.id === foto);
    if (!photo) {
      wrong(`no existe la foto ${show(foto)}`);
      continue;
    }
    const wall = room.walls.findIndex((w) => w.id === en);
    if (wall < 0 && en !== "piso") {
      wrong(`no existe el muro ${show(en)}`);
      continue;
    }
    const ray = rayOf(photo, u, v);
    let point: Vec3 | null = null;
    if (wall < 0) point = hitFloor(room, photo.position, ray);
    else {
      const hit = hitWall(room, photo.position, ray);
      const target = room.walls[wall];
      const top = room.ceiling ?? Infinity;
      if (target && hit?.wall === wall && hit.point.z >= 0 && hit.point.z <= top) {
        const share = hit.along / target.length;
        point = {
          x: target.a.x + (target.b.x - target.a.x) * share,
          y: target.a.y + (target.b.y - target.a.y) * share,
          z: hit.point.z,
        };
      }
    }
    if (!point) {
      wrong(`el punto (${u}, ${v}) de la foto ${foto} no cae en ${en}`);
      continue;
    }
    const { x, y, z } = point;
    const repeated = marks.some(
      (m) =>
        m.tipo === tipo && Math.hypot(m.point.x - x, m.point.y - y, m.point.z - z) < SAME_MARK_MM,
    );
    if (repeated) continue;
    marks.push({ id: `i${marks.length + 1}`, tipo, point, wall: wall < 0 ? null : wall });
  }
  return { marks, faults };
}

/**
 * Puts a correction over the answer before it. Only what was wrong changes: what had been accepted
 * stays, even when the correction says something else about it, and what was wrong and the
 * correction does not mention stays as it was, with its name. `known`: the boxes of the scan.
 */
export function merge(
  before: Answer,
  after: Answer,
  faults: readonly Fault[],
  known: ReadonlySet<string>,
): Answer {
  const wrong = new Set(faults.flatMap((f) => f.about));
  const equipos = after.equipos.filter((e) => e.bultos.every((ref) => wrong.has(boxOf(ref))));
  const said = new Set(equipos.flatMap((e) => e.bultos));
  const cuts = after.partir.filter((p) => wrong.has(p.bulto));
  // Cut in another way, or not cut any more: the names of its old pieces mean nothing now.
  const recut = new Set(
    before.partir
      .filter((old) => {
        const again = cuts.filter((p) => p.bulto === old.bulto);
        const same = again.some((p) => JSON.stringify(p) === JSON.stringify(old));
        return wrong.has(old.bulto) && !same && (again.length > 0 || said.has(old.bulto));
      })
      .map((p) => p.bulto),
  );
  const replaced = (ref: string) =>
    said.has(ref) ||
    recut.has(boxOf(ref)) ||
    said.has(boxOf(ref)) ||
    [...said].some((other) => boxOf(other) === ref);
  const kept = before.equipos.flatMap((piece) => {
    if (!piece.bultos.some((ref) => wrong.has(boxOf(ref)))) return [piece];
    const bultos = piece.bultos.filter(
      (ref, i) => known.has(boxOf(ref)) && !replaced(ref) && piece.bultos.indexOf(ref) === i,
    );
    if (bultos.length === 0) return [];
    if (bultos.length === piece.bultos.length) return [piece];
    // Its shape was thought for all of them.
    const { plantilla, nombre } = piece;
    return [{ bultos, plantilla, nombre }];
  });
  const again = new Set(cuts.map((p) => p.bulto));
  return {
    vanos: [
      ...before.vanos.filter((v) => !wrong.has(v.id)),
      ...after.vanos.filter((v) => wrong.has(v.id)),
    ],
    partir: [
      ...before.partir.filter(
        ({ bulto }) =>
          !wrong.has(bulto) || (known.has(bulto) && !recut.has(bulto) && !again.has(bulto)),
      ),
      ...cuts,
    ],
    equipos: [...kept, ...equipos],
    instalaciones: [
      ...before.instalaciones.filter((_, i) => !wrong.has(`instalaciones/${i}`)),
      ...(faults.some((f) => f.about.some((a) => a.startsWith("instalaciones/")))
        ? after.instalaciones
        : []),
    ],
  };
}
