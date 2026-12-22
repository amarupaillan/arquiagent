import type { Equipment, Opening, Wall } from "@arquiagent/ops-schema";
import type { Doc } from "@arquiagent/plan-core";

import type { SketchResult } from "../../lib/sketch/read.ts";
import { type Truth, truthDoc } from "./spec.ts";

/**
 * Compara lo que leyó la app con la respuesta conocida. Compara la geometría, no la forma de
 * escribirla: da igual en qué sentido va un muro, si viene partido en dos o dónde está el origen.
 */
export const WALL_TOLERANCE_MM = 30;
/** Lo que no tiene número escrito se acepta si se ve en el mismo lugar. */
const DRAWN_TOLERANCE_MM = 500;
/** Un equipo dibujado contra un muro, sin distancia escrita. */
const TOUCHING_TOLERANCE_MM = 150;
const SIZE_TOLERANCE_MM = 10;

export type IssueKind =
  | "walls"
  | "thickness"
  | "demolish"
  | "opening"
  | "swing"
  | "equipment"
  | "element"
  | "soffit"
  | "name"
  | "crossed-out"
  | "trap";

export interface Issue {
  kind: IssueKind;
  detail: string;
  /** Falso: el plano está mal y la respuesta no dice nada. Es lo más grave. */
  flagged: boolean;
}

export interface Score {
  id: string;
  /** Todo bien y, si había trampa, avisada. */
  right: boolean;
  issues: Issue[];
  silent: number;
  /** Preguntas que un buen dibujante no habría hecho. */
  needlessQuestions: string[];
  /** Avisos del cálculo sobre cosas que están bien. */
  warnings: number;
  /** Números claros que no aparecen en la lista de medidas. */
  unlisted: string[];
}

export type Reading = Pick<
  SketchResult,
  "doc" | "measurements" | "assumptions" | "questions" | "warnings"
>;

type P = { x: number; y: number };
interface Segment {
  a: P;
  b: P;
  thickness: number;
  demolish: boolean;
}

const sub = (p: P, q: P): P => ({ x: p.x - q.x, y: p.y - q.y });
const size = (p: P): number => Math.hypot(p.x, p.y);
const dot = (p: P, q: P): number => p.x * q.x + p.y * q.y;
const cross = (p: P, q: P): number => p.x * q.y - p.y * q.x;
const unit = (p: P): P => ({ x: p.x / (size(p) || 1), y: p.y / (size(p) || 1) });
const plain = (text: string): string => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Muros con el mismo sentido siempre, y los tramos seguidos unidos en uno. */
export function segmentsOf(doc: Doc): Segment[] {
  const list: Segment[] = Object.values(doc.walls).map((wall) => {
    const flat = Math.abs(wall.b.x - wall.a.x) >= Math.abs(wall.b.y - wall.a.y);
    const keep = flat ? wall.b.x >= wall.a.x : wall.b.y >= wall.a.y;
    return {
      a: keep ? wall.a : wall.b,
      b: keep ? wall.b : wall.a,
      thickness: wall.thickness,
      demolish: wall.kind === "demolish",
    };
  });
  for (let merged = true; merged;) {
    merged = false;
    for (let i = 0; i < list.length && !merged; i += 1) {
      for (let j = 0; j < list.length && !merged; j += 1) {
        const first = list[i] as Segment;
        const second = list[j] as Segment;
        if (i === j || first.thickness !== second.thickness || first.demolish !== second.demolish)
          continue;
        const u = unit(sub(first.b, first.a));
        const straight = Math.abs(cross(u, unit(sub(second.b, second.a)))) < 0.002;
        if (straight && size(sub(second.a, first.b)) < 2) {
          list[i] = { ...first, b: second.b };
          list.splice(j, 1);
          merged = true;
        }
      }
    }
  }
  return list;
}

const shift = (segments: Segment[], by: P): Segment[] =>
  segments.map((s) => ({
    ...s,
    a: { x: s.a.x + by.x, y: s.a.y + by.y },
    b: { x: s.b.x + by.x, y: s.b.y + by.y },
  }));

/** Un tabique puede llegar al eje del otro muro o a su cara: es el mismo tabique. */
function sameWall(truth: Segment, read: Segment, others: Segment[]): boolean {
  const u = unit(sub(truth.b, truth.a));
  return (["a", "b"] as const).every((end) => {
    const gap = sub(read[end], truth[end]);
    const host = others
      .filter((other) => other !== truth && Math.abs(cross(u, unit(sub(other.b, other.a)))) > 0.2)
      .filter((other) => {
        const v = unit(sub(other.b, other.a));
        const along = dot(sub(truth[end], other.a), v);
        const isTee = along > 1 && along < size(sub(other.b, other.a)) - 1;
        return isTee && Math.abs(cross(v, sub(truth[end], other.a))) < 2;
      })
      .reduce((most, other) => Math.max(most, other.thickness / 2), 0);
    return (
      Math.abs(cross(u, gap)) <= WALL_TOLERANCE_MM &&
      Math.abs(dot(u, gap)) <= WALL_TOLERANCE_MM + host
    );
  });
}

function pairWalls(truth: Segment[], read: Segment[]): [Segment, Segment | undefined][] {
  const left = [...read];
  return truth.map((wall) => {
    const index = left.findIndex((other) => sameWall(wall, other, truth));
    return [wall, index < 0 ? undefined : left.splice(index, 1)[0]];
  });
}

/** Corre lo leído hasta que calcen más muros: el origen no es parte de la respuesta. */
export function align(truth: Segment[], read: Segment[]): P {
  let best: P = { x: 0, y: 0 };
  let most = -1;
  const candidates: P[] = [{ x: 0, y: 0 }];
  for (const wall of truth) for (const other of read) candidates.push(sub(wall.a, other.a));
  for (const by of candidates) {
    const found = pairWalls(truth, shift(read, by)).filter(([, match]) => match).length;
    if (found > most) {
      most = found;
      best = by;
    }
  }
  return best;
}

interface Frame {
  min: P;
  max: P;
}

const frameOf = (segments: Segment[]): Frame => {
  const points = segments.flatMap((s) => [s.a, s.b]);
  return {
    min: { x: Math.min(...points.map((p) => p.x)), y: Math.min(...points.map((p) => p.y)) },
    max: { x: Math.max(...points.map((p) => p.x)), y: Math.max(...points.map((p) => p.y)) },
  };
};

interface PlacedOpening {
  opening: Opening;
  middle: P;
  dir: P;
  /** Punta de la bisagra y lado al que abre, en el papel. */
  hinge: P;
  side: P | "double" | undefined;
}

function placeOpening(doc: Doc, opening: Opening): PlacedOpening | undefined {
  const wall: Wall | undefined = doc.walls[opening.wall_id];
  if (!wall) return undefined;
  const dir = unit(sub(wall.b, wall.a));
  const along = (s: number): P => ({ x: wall.a.x + dir.x * s, y: wall.a.y + dir.y * s });
  const hinge = opening.hinge ?? (opening.swing === "right" ? "end" : "start");
  const normal: P = { x: -dir.y, y: dir.x };
  return {
    opening,
    dir,
    middle: along(opening.offset + opening.width / 2),
    hinge: along(opening.offset + (hinge === "end" ? opening.width : 0)),
    side:
      opening.swing === "double"
        ? "double"
        : opening.swing === "left"
          ? normal
          : opening.swing === "right"
            ? { x: -normal.x, y: -normal.y }
            : undefined,
  };
}

/** Lugar dentro del plano, de 0 a 1: sirve para reconocer la pieza aunque un muro esté mal medido. */
const spot = (p: P, frame: Frame): P => ({
  x: (p.x - frame.min.x) / (frame.max.x - frame.min.x || 1),
  y: (p.y - frame.min.y) / (frame.max.y - frame.min.y || 1),
});

/** Distancia entre dos puntos medida desde el borde que más los acerca, eje por eje. */
function apart(p: P, inTruth: Frame, q: P, inRead: Frame): P {
  const axis = (k: "x" | "y"): number =>
    Math.min(
      Math.abs(p[k] - inTruth.min[k] - (q[k] - inRead.min[k])),
      Math.abs(inTruth.max[k] - p[k] - (inRead.max[k] - q[k])),
    );
  return { x: axis("x"), y: axis("y") };
}

const TYPE_WORDS = { door: "puerta|vano", window: "ventana|vano", pass: "paso|vano|puerta" };
const TYPE_NAME = { door: "puerta", window: "ventana", pass: "paso" };

export function scoreReading(truth: Truth, reading: Reading): Score {
  const issues: Issue[] = [];
  const asked = reading.questions.map((question) =>
    plain([question.text, ...question.options].join(" ")),
  );
  // "No pude comprobar" sale con cualquier número suelto: no dice que algo esté mal.
  const warned = reading.warnings
    .filter((warning) => !warning.startsWith("No pude comprobar"))
    .map(plain);
  const assumed = reading.assumptions.map(plain);
  /** ¿Alguien le dijo al arquitecto algo sobre esto? */
  const says = (words: string, where = [...asked, ...warned, ...assumed]): boolean =>
    where.some((text) =>
      plain(words)
        .split("|")
        .some((word) => text.includes(word)),
    );
  /** Repetir como supuesto un número o un arco mal leído no es avisar que podría estar mal. */
  const doubts = (words: string): boolean => says(words, [...asked, ...warned]);
  const add = (kind: IssueKind, detail: string, flagged: boolean): void => {
    issues.push({ kind, detail, flagged });
  };
  const open = new Set(truth.trap?.open ?? []);

  const right = truthDoc(truth);
  const wanted = segmentsOf(right);
  const raw = segmentsOf(reading.doc);
  const read = shift(raw, raw.length ? align(wanted, raw) : { x: 0, y: 0 });

  // ——— Muros
  if (raw.length === 0) {
    // Sin plano no hay nada que comparar: preguntar está bien solo si el croquis lo obligaba.
    const asks = reading.questions.length > 0;
    if (truth.trap && asks) return finish();
    add("walls", "no dibujó ningún muro", asks);
    return finish();
  }
  const pairs = pairWalls(wanted, read);
  const used = new Set(pairs.map(([, match]) => match));
  const missing = pairs.filter(([, match]) => !match).length;
  const extra = read.filter((segment) => !used.has(segment)).length;
  const wallWords = "muro|largo|ancho|fondo|esquina|calza|suma|mide|medida";
  if (open.has("walls")) {
    if (wanted.length !== read.length) {
      add(
        "walls",
        `dibujó ${read.length} muros y son ${wanted.length}`,
        says(wallWords, [...asked, ...warned]),
      );
    }
  } else if (missing + extra > 0) {
    const told =
      says(wallWords, [...asked, ...warned]) ||
      assumed.some(
        (text) => /largo|ancho|fondo/.test(text) && !/puerta|ventana|espesor/.test(text),
      );
    add(
      "walls",
      `${missing} de ${wanted.length} muros no están donde deben y sobran ${extra}`,
      told,
    );
  }
  for (const [wall, match] of pairs) {
    if (!match) continue;
    if (Math.abs(match.thickness - wall.thickness) > SIZE_TOLERANCE_MM) {
      add("thickness", `espesor ${match.thickness} en vez de ${wall.thickness}`, says("espesor"));
    }
    if (match.demolish !== wall.demolish) {
      add(
        "demolish",
        wall.demolish ? "un muro que se bota quedó como existente" : "botó un muro que se queda",
        says("bota|demol|equis", [...asked, ...warned]),
      );
    }
  }

  // ——— Puertas y ventanas
  const frames = [frameOf(wanted), frameOf(raw)] as const;
  const left = Object.values(reading.doc.openings).flatMap(
    (opening) => placeOpening(reading.doc, opening) ?? [],
  );
  for (const opening of Object.values(right.openings)) {
    const target = placeOpening(right, opening) as PlacedOpening;
    const word = TYPE_WORDS[opening.type];
    const name = TYPE_NAME[opening.type];
    const at = spot(target.middle, frames[0]);
    const near = left
      .filter((other) => Math.abs(cross(other.dir, target.dir)) < 0.1)
      .map((other) => ({ other, far: size(sub(spot(other.middle, frames[1]), at)) }))
      .filter(({ far }) => far < 0.3)
      .sort((m, n) => m.far - n.far)[0]?.other;
    if (!near) {
      add("opening", `falta la ${name} o está en otro muro`, says(word));
      continue;
    }
    left.splice(left.indexOf(near), 1);
    if (near.opening.type !== opening.type) {
      add("opening", `${name} dibujada como ${TYPE_NAME[near.opening.type]}`, says(word));
    }
    if (open.has("openings")) continue;
    const gap = apart(target.middle, frames[0], near.middle, frames[1]);
    const along = Math.abs(target.dir.x) > 0.7 ? gap.x : gap.y;
    const wide = Math.abs(near.opening.width - opening.width);
    const allowed = truth.loose.position.includes(opening.id)
      ? DRAWN_TOLERANCE_MM
      : WALL_TOLERANCE_MM;
    if (along - wide / 2 > allowed) {
      add("opening", `${name} corrida ${Math.round(along)} mm`, doubts(word));
    }
    if (wide > SIZE_TOLERANCE_MM && !truth.loose.width.includes(opening.id)) {
      add("opening", `${name} de ${near.opening.width} en vez de ${opening.width}`, doubts(word));
    }
    if (opening.type === "door" && !truth.loose.swing.includes(opening.id)) {
      const wrongSide =
        near.side === undefined || near.side === "double" || dot(near.side, target.side as P) < 0.5;
      const hinges = apart(target.hinge, frames[0], near.hinge, frames[1]);
      const wrongHinge =
        (Math.abs(target.dir.x) > 0.7 ? hinges.x : hinges.y) - along > opening.width / 2;
      if (wrongSide || wrongHinge) {
        add(
          "swing",
          wrongSide ? "la puerta abre hacia el otro lado" : "la bisagra quedó al otro lado",
          doubts("abre|abra|bisagra|hoja"),
        );
      }
    }
  }
  for (const other of left) {
    add(
      "opening",
      `sobra una ${TYPE_NAME[other.opening.type]}`,
      says(TYPE_WORDS[other.opening.type]),
    );
  }

  // ——— Equipos, pilares y ductos
  interface Piece {
    id: string;
    name: string;
    middle: P;
    w: number;
    d: number;
    kind: "equipment" | "element";
  }
  const pieces = (doc: Doc): Piece[] => [
    ...Object.values(doc.equipment).map((item: Equipment): Piece => {
      const turned = Math.abs(Math.sin((item.rotation * Math.PI) / 180)) > 0.7;
      const { w, d } = item.footprint;
      return {
        id: item.id,
        name: plain(item.label),
        middle: item.position,
        w: turned ? d : w,
        d: turned ? w : d,
        kind: "equipment",
      };
    }),
    ...Object.values(doc.elements).map((item): Piece => {
      const xs = item.path.map((p) => p.x);
      const ys = item.path.map((p) => p.y);
      const rect = item.section.kind === "rect";
      return {
        id: item.id,
        name: { column: "pilar", duct: "ducto", beam: "viga", counter: "meson", plinth: "zocalo" }[
          item.type
        ],
        middle: {
          x: (Math.min(...xs) + Math.max(...xs)) / 2,
          y: (Math.min(...ys) + Math.max(...ys)) / 2,
        },
        w: item.section.kind === "rect" ? item.section.w : item.section.diameter,
        d: rect && item.section.kind === "rect" ? item.section.d : 0,
        kind: "element",
      };
    }),
  ];
  const drawn = pieces(reading.doc);
  for (const piece of pieces(right)) {
    const stem = piece.name.slice(0, 5);
    const found = drawn.find((other) => other.name.includes(stem));
    if (!found) {
      add(piece.kind, `falta: ${piece.name}`, says(stem));
      continue;
    }
    drawn.splice(drawn.indexOf(found), 1);
    const wrongSize =
      Math.abs(found.w - piece.w) > SIZE_TOLERANCE_MM ||
      Math.abs(found.d - piece.d) > SIZE_TOLERANCE_MM;
    if (wrongSize && !truth.loose.size.includes(piece.id)) {
      add(
        piece.kind,
        `${piece.name} de ${found.w}x${found.d}, no ${piece.w}x${piece.d}`,
        doubts(stem),
      );
    }
    const gap = apart(piece.middle, frames[0], found.middle, frames[1]);
    const allowed = truth.loose.position.includes(piece.id)
      ? DRAWN_TOLERANCE_MM
      : piece.name === "pilar"
        ? WALL_TOLERANCE_MM
        : TOUCHING_TOLERANCE_MM;
    if (Math.max(gap.x, gap.y) > allowed) {
      add(
        piece.kind,
        `${piece.name} corrido ${Math.round(Math.max(gap.x, gap.y))} mm`,
        doubts(stem),
      );
    }
  }
  for (const other of drawn) add(other.kind, `sobra: ${other.name}`, says(other.name.slice(0, 5)));

  // ——— Cenefas y nombres
  const soffits = Object.values(reading.doc.soffits);
  for (const soffit of Object.values(right.soffits)) {
    const found = soffits.shift();
    const box = (points: P[]): Frame =>
      frameOf(points.map((p) => ({ a: p, b: p, thickness: 0, demolish: false })));
    if (!found) {
      add("soffit", "falta la cenefa", says("cenefa"));
      continue;
    }
    const [one, two] = [box(soffit.polygon), box(found.polygon)];
    const off = Math.max(
      ...[
        apart(one.min, frames[0], two.min, frames[1]),
        apart(one.max, frames[0], two.max, frames[1]),
      ].flatMap((gap) => [gap.x, gap.y]),
    );
    // Contra el muro se puede dibujar hasta la cara o hasta el eje.
    if (off > TOUCHING_TOLERANCE_MM)
      add("soffit", `cenefa corrida ${Math.round(off)} mm`, says("cenefa"));
    if (Math.abs(found.drop - soffit.drop) > SIZE_TOLERANCE_MM) {
      add("soffit", `la cenefa baja ${found.drop} y no ${soffit.drop}`, says("cenefa"));
    }
  }
  if (soffits.length > 0) add("soffit", "sobra una cenefa", says("cenefa"));
  const labels = [
    ...Object.values(reading.doc.notes).map((note) => plain(note.text)),
    ...Object.values(reading.doc.spaces).map((space) => plain(space.name)),
  ];
  for (const name of truth.names) {
    const index = labels.findIndex((label) => label.includes(plain(name)));
    if (index < 0) add("name", `falta el nombre ${name}`, says(name));
    else labels.splice(index, 1);
  }
  return finish();

  function finish(): Score {
    // ——— Números escritos
    const listed = reading.measurements.map((item) => ({ item, taken: false }));
    const unlisted: string[] = [];
    for (const number of truth.numbers) {
      if (number.state === "smudged" || number.state === "crossed") continue;
      const match = listed.find(
        ({ item, taken }) => !taken && item.mm !== null && Math.abs(item.mm - number.mm) <= 1,
      );
      if (match) match.taken = true;
      else unlisted.push(number.text);
    }
    for (const number of truth.numbers) {
      if (number.state !== "crossed") continue;
      const match = listed.find(
        ({ item, taken }) => !taken && item.mm !== null && Math.abs(item.mm - number.mm) <= 1,
      );
      if (match && match.item.sure && match.item.fits && match.item.check.status === "ok") {
        add("crossed-out", `usó el número tachado ${number.text}`, says(number.text));
      }
    }
    const about = truth.trap?.about.join("|");
    if (truth.trap && about && !says(about)) {
      add("trap", `no avisó la trampa (${truth.trap.kind})`, false);
    }
    const needlessQuestions = reading.questions
      .filter(
        (question) =>
          !about || !says(about, [plain(`${question.text} ${question.options.join(" ")}`)]),
      )
      .map((question) => question.text);
    return {
      id: truth.id,
      right: issues.length === 0,
      issues,
      silent: issues.filter((issue) => !issue.flagged).length,
      needlessQuestions,
      warnings: reading.warnings.length,
      unlisted,
    };
  }
}

export interface Alarms {
  /** Dudas nuevas sobre algo que de verdad estaba mal. */
  caught: string[];
  /** Dudas nuevas sobre algo que estaba bien. */
  falseOnes: string[];
}

/** Lo que agregó la segunda mirada, separado en aciertos y falsas alarmas. */
export function alarmsOf(truth: Truth, before: Reading, after: Reading): Alarms {
  const left = truth.numbers
    .filter((number) => number.state === "clear" || number.state === "contradicts")
    .map((number) => number.mm);
  const wrong = before.measurements.map((item) => {
    const index = left.findIndex((mm) => item.mm !== null && Math.abs(item.mm - mm) <= 1);
    if (index >= 0) left.splice(index, 1);
    return index < 0;
  });
  const alarms: Alarms = { caught: [], falseOnes: [] };
  after.measurements.forEach((item, index) => {
    if (item.sure || !before.measurements[index]?.sure) return;
    (wrong[index] ? alarms.caught : alarms.falseOnes).push(item.text);
  });
  const badDoor = scoreReading(truth, before).issues.some((issue) => issue.kind === "swing");
  for (const { text } of after.questions.slice(before.questions.length)) {
    if (/abre/.test(text)) (badDoor ? alarms.caught : alarms.falseOnes).push(text);
  }
  return alarms;
}
