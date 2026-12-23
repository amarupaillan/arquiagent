import type { Vec3 } from "@arquiagent/scene-core";
import type { Answer, Template } from "./answer.ts";
import { cornersOf, fromLocal, hitFloor, hitWall, rayOf, toLocal } from "./room.ts";
import type { Room, RoomBox } from "./room.ts";
import { parseSpecial, type Special, SpecialRejected } from "./special.ts";

/** How far a piece made of several boxes may go outside all of them, mm. */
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
const show = (text: string): string => `«${text.replace(/[^\p{L}\p{N} /_-]/gu, "").slice(0, 50)}»`;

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
  for (const { bultos, plantilla, nombre, especial } of answer.equipos) {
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
    found.push({ bultos, nombre: nameOf(nombre), plantilla: template, box, special });
  }
  for (const [id, box] of pieces) {
    if (used.has(id)) continue;
    // Named wrong a moment ago: once is enough.
    if (!faults.some((f) => f.about.includes(boxOf(id)))) {
      faults.push({ about: [boxOf(id)], message: `Falta decir qué es el bulto ${id}.` });
    }
    found.push({ bultos: [id], nombre: UNNAMED, plantilla: "generico", box, special: null });
  }
  return found.map((piece, i) => ({ ...piece, id: `e${i + 1}` }));
}

/** A name is shown to people: letters, numbers and little else, so that it cannot be a link. */
function nameOf(text: string): string {
  const clean = text
    .replace(/[^\p{L}\p{N} ,()'-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60)
    .trim();
  return clean === "" ? UNNAMED : clean;
}

type Range = readonly [number, number];

/**
 * The box around several, in the frame of the first. null when it takes in space that belongs to
 * none of them.
 */
function join(boxes: readonly RoomBox[], slack: number): RoomBox | null {
  const [first] = boxes;
  if (!first || boxes.length === 1) return first ?? null;
  const straight = boxes.every(({ angle }) => {
    const off = (((angle - first.angle) % 90) + 90) % 90;
    return Math.min(off, 90 - off) <= JOIN_TURN;
  });
  if (!straight) return null;
  const ranges = boxes.map((box) => {
    const corners = cornersOf(box).map((p) => toLocal(first, p));
    return (["x", "y", "z"] as const).map((axis): Range => {
      const values = corners.map((p) => p[axis]);
      return [Math.min(...values), Math.max(...values)];
    });
  });
  const whole = [0, 1, 2].map((axis): Range => [
    Math.min(...ranges.map((r) => r[axis]?.[0] ?? 0)),
    Math.max(...ranges.map((r) => r[axis]?.[1] ?? 0)),
  ]);
  if (!covered(whole, ranges, slack)) return null;
  const [x, y, z] = whole as [Range, Range, Range];
  const most = (side: keyof RoomBox["error"]) => Math.max(...boxes.map((b) => b.error[side]));
  return {
    id: first.id,
    center: fromLocal(first, { x: (x[0] + x[1]) / 2, y: (y[0] + y[1]) / 2, z: z[0] }),
    width: x[1] - x[0],
    depth: y[1] - y[0],
    height: z[1] - z[0],
    angle: first.angle,
    error: {
      width: most("width"),
      depth: most("depth"),
      height: most("height"),
      base: most("base"),
    },
  };
}

/** Every bit of `whole` is in some of the parts, each one grown by `slack`. */
function covered(whole: readonly Range[], parts: readonly Range[][], slack: number): boolean {
  const grown = parts.map((part) => part.map(([a, b]): Range => [a - slack, b + slack]));
  const middles = whole.map(([from, to], axis) => {
    const marks = grown.flatMap((part) => part[axis] ?? []).filter((m) => m > from && m < to);
    const edges = [from, ...marks.sort((a, b) => a - b), to];
    return edges.slice(1).map((edge, i) => (edge + (edges[i] ?? edge)) / 2);
  });
  const [xs = [], ys = [], zs = []] = middles;
  return xs.every((x) =>
    ys.every((y) =>
      zs.every((z) =>
        grown.some((part) =>
          [x, y, z].every((value, axis) => {
            const [a, b] = part[axis] ?? [0, 0];
            return a <= value && value <= b;
          }),
        ),
      ),
    ),
  );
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
 * stays, even when the correction says something else about it.
 */
export function merge(before: Answer, after: Answer, faults: readonly Fault[]): Answer {
  const wrong = new Set(faults.flatMap((f) => f.about));
  const open = (refs: readonly string[]) => refs.every((ref) => wrong.has(boxOf(ref)));
  const kept = before.equipos.filter((e) => !e.bultos.some((ref) => wrong.has(boxOf(ref))));
  return {
    vanos: [
      ...before.vanos.filter((v) => !wrong.has(v.id)),
      ...after.vanos.filter((v) => wrong.has(v.id)),
    ],
    partir: [
      ...before.partir.filter((p) => !wrong.has(p.bulto)),
      ...after.partir.filter((p) => wrong.has(p.bulto)),
    ],
    equipos: [...kept, ...after.equipos.filter((e) => open(e.bultos))],
    instalaciones: [
      ...before.instalaciones.filter((_, i) => !wrong.has(`instalaciones/${i}`)),
      ...(faults.some((f) => f.about.some((a) => a.startsWith("instalaciones/")))
        ? after.instalaciones
        : []),
    ],
  };
}
