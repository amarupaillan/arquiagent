import { apply, type Doc, type Drawing, emptyDoc, planDrawing } from "@arquiagent/plan-core";

import { namedByAnswer, questionKey } from "../../../lib/imports/answers";
import {
  type CodeList,
  codesOf as codeList,
  listedName,
  matchList,
  PLAN_CODE as CODE,
} from "../../../lib/imports/code-names";
import {
  type Answer,
  type Changes,
  corrected,
  doubtOps,
  type OpeningKind,
  scaleSettled,
  toReview,
  UNNAMED,
} from "../../../lib/imports/changes";
import type { ImportPiece, LooseText, Reading } from "../../../lib/imports/contract";
import { metres } from "../format";
import { boxOf, inside, type Point } from "../geometry";
import { readMeasure, type TypedMeasure } from "../measure-input";

/** Lo que la persona corrige en la vista previa. Cada función devuelve otra lista de correcciones. */
const others = <T extends { id: string }>(items: readonly T[], id: string): T[] =>
  items.filter((item) => item.id !== id);

export const removing = (changes: Changes, id: string): Changes => ({
  ...changes,
  removed: [...new Set([...changes.removed, id])],
});
export const naming = (changes: Changes, id: string, name: string): Changes => ({
  ...changes,
  names: [...others(changes.names, id), { id, name: name.trim().slice(0, 120) }],
});
/** Los códigos que la oficina escribe sobre un equipo ("K23"): el lector los deja entre las pistas. */
const codesOf = (piece: ImportPiece): string => codeList(piece).join("+");

/** Los demás equipos con el mismo código que siguen por revisar: son lo mismo. */
export function sameCode(piece: ImportPiece, doubts: readonly ImportPiece[]): ImportPiece[] {
  const code = codesOf(piece);
  if (code === "") return [];
  return doubts.filter((other) => other.id !== piece.id && codesOf(other) === code);
}
/** Los lugares donde está escrito el código de esta pieza y no se encontró un dibujo. */
export const undrawn = (piece: ImportPiece, open: readonly LooseText[]): LooseText | undefined => {
  const code = codesOf(piece);
  return open.find(({ kind, subject }) => kind === "code" && subject === code);
};
/**
 * Le pone nombre a una pieza y a las que llevan su mismo código. Donde está el código y no hay un
 * dibujo (`open`), pone el equipo con ese nombre y su medida por revisar.
 */
export function namingAll(
  changes: Changes,
  piece: ImportPiece,
  doubts: readonly ImportPiece[],
  name: string,
  open: readonly LooseText[] = [],
): Changes {
  const named = [piece, ...sameCode(piece, doubts)].reduce(
    (now, { id }) => naming(now, id, name),
    changes,
  );
  // Cambiar el nombre de una pieza ya revisada no contesta por las demás.
  const question = doubts.some(({ id }) => id === piece.id) ? undrawn(piece, open) : undefined;
  return question ? answering(named, question, { as: "missing", name }) : named;
}
/** Da por buena una pieza y las dudosas de su mismo código con el mismo nombre. */
export const checkingAll = (
  changes: Changes,
  piece: ImportPiece,
  doubts: readonly ImportPiece[],
): Changes =>
  [piece, ...sameCode(piece, doubts).filter(({ name }) => name === piece.name)].reduce(
    (now, { id }) => checking(now, id),
    changes,
  );
export const retyping = (changes: Changes, id: string, type: OpeningKind): Changes => ({
  ...changes,
  openings: [...others(changes.openings, id), { id, type }],
});
/** No es un mueble: es un equipo. Lo que se había dicho de él como mueble ya no vale. */
export const asEquipment = (changes: Changes, id: string): Changes => ({
  ...changes,
  equipment: [...new Set([...changes.equipment, id])],
  names: others(changes.names, id),
  checked: changes.checked.filter((other) => other !== id),
});
export const checking = (changes: Changes, id: string): Changes => ({
  ...changes,
  checked: [...new Set([...changes.checked, id])],
  // El nombre que propuso la IA pasa a ser suyo.
  names: changes.names.map((item) => (item.id === id ? { id, name: item.name } : item)),
});

/** Suma lo que propuso la IA. Nunca pisa un nombre que escribió la persona. */
export function withProposedNames(
  changes: Changes,
  proposed: ReadonlyArray<{ id: string; name: string | null }>,
): Changes {
  const own = new Set([
    ...changes.names.filter((item) => !item.ai).map((item) => item.id),
    ...changes.removed,
    ...changes.checked,
  ]);
  const fresh = proposed.flatMap(({ id, name }) =>
    name && !own.has(id) ? [{ id, name, ai: true }] : [],
  );
  const ids = new Set(fresh.map((item) => item.id));
  return { ...changes, names: [...changes.names.filter((item) => !ids.has(item.id)), ...fresh] };
}

/**
 * Pone los nombres del listado en lugar de los que puso uno anterior. No toca los que escribió la
 * persona, ni las piezas que quitó o dio por buenas.
 */
export function withListedNames(reading: Reading, changes: Changes, list: CodeList): Changes {
  const names = changes.names.filter((item) => !item.listed);
  const now = { ...changes, names };
  const own = new Set([
    ...names.filter((item) => !item.ai).map((item) => item.id),
    ...changes.checked,
    ...namedByAnswer(reading, changes.answers),
  ]);
  const fresh = matchList(corrected(reading, now).pieces, reading.questions, list).names.flatMap(
    ({ id, name }) =>
      own.has(id) ? [] : [{ id, name, listed: true, ...(list.photo ? { ai: true } : {}) }],
  );
  const ids = new Set(fresh.map((item) => item.id));
  return { ...now, names: [...names.filter((item) => !ids.has(item.id)), ...fresh] };
}

export interface Preview {
  doc: Doc;
  drawing: Drawing;
  pieces: ImportPiece[];
  /** Lo que falta mirar. */
  doubts: ImportPiece[];
  /** Lo que no se pudo armar, en palabras simples. */
  problem: string | null;
}

/** Contesta una pregunta. Volver a contestarla cambia la respuesta. */
export function answering(changes: Changes, question: LooseText, answer: Reply): Changes {
  const key = questionKey(question);
  const { ids = [], name = null } = answer;
  const tied = new Set(ids);
  return {
    ...changes,
    // Lo que acaba de decir manda sobre un nombre anterior del mismo equipo.
    names:
      question.kind === "text" || name !== null
        ? changes.names.filter((item) => !tied.has(item.id))
        : changes.names,
    answers: [
      ...changes.answers.filter((item) => item.question !== key),
      { question: key, as: answer.as, ids: [...ids], name: name?.trim().slice(0, 120) || null },
    ],
  };
}
export interface Reply {
  as: Answer["as"];
  ids?: readonly string[];
  name?: string | null;
}

const NEAR_MM = 1500;

/** El equipo más cercano a cada lugar donde está el texto. Vacío si en alguno no hay ninguno cerca. */
export function besideOf(
  { doc, pieces }: Pick<Preview, "doc" | "pieces">,
  question: LooseText,
  mmPerUnit: number,
): ImportPiece[] {
  const usable = pieces.filter(
    (piece) => piece.kind === "equipment" && (question.kind === "text" || codesOf(piece) === ""),
  );
  const found = question.at.map(([x, y]) => {
    let best: { piece: ImportPiece; far: number } | null = null;
    for (const piece of usable) {
      const item = Object.hasOwn(doc.equipment, piece.id) ? doc.equipment[piece.id] : undefined;
      if (!item) continue;
      const turn = (-item.rotation * Math.PI) / 180;
      const dx = x * mmPerUnit - item.position.x;
      const dy = y * mmPerUnit - item.position.y;
      const along = Math.abs(dx * Math.cos(turn) - dy * Math.sin(turn)) - item.footprint.w / 2;
      const across = Math.abs(dx * Math.sin(turn) + dy * Math.cos(turn)) - item.footprint.d / 2;
      const far = Math.hypot(Math.max(0, along), Math.max(0, across));
      if (far <= NEAR_MM && (best === null || far < best.far)) best = { piece, far };
    }
    return best;
  });
  const near = found.flatMap((item) => (item ? [item.piece] : []));
  return near.length === question.at.length ? [...new Set(near)] : [];
}

/**
 * Lo dudoso, con los equipos del mismo código juntos: se pregunta una vez por código. `count`: cuántas
 * veces está en el plano, con los lugares donde está escrito y no hay un dibujo.
 */
export function doubtGroups(
  doubts: readonly ImportPiece[],
  open: readonly LooseText[] = [],
): Array<{ piece: ImportPiece; count: number }> {
  const groups = new Map<string, { piece: ImportPiece; count: number }>();
  for (const piece of doubts) {
    const key = codesOf(piece) || piece.id;
    const group = groups.get(key);
    if (group) group.count += 1;
    else groups.set(key, { piece, count: 1 + (undrawn(piece, open)?.at.length ?? 0) });
  }
  // Lo que más se repite primero: esa respuesta es la que más resuelve.
  return [...groups.values()].sort((a, b) => b.count - a.count);
}

/** "El 10 aparece 37 veces: ¿qué equipo es?" null: ya tiene nombre, o no lleva código. */
export function codeQuestion(piece: ImportPiece, count: number): string | null {
  const codes = codeList(piece);
  if (codes.length === 0 || piece.name !== `${UNNAMED} ${codes.join(" + ")}`) return null;
  const times = count > 1 ? ` aparece ${count} veces` : "";
  return codes.length === 1
    ? `El ${codes[0]}${times}: ¿qué equipo es?`
    : `${codes.join(" y ")} van juntos: ¿qué equipo es?`;
}

const USUAL = [
  "Mesón",
  "Repisa",
  "Estante",
  "Lavamanos",
  "Lavadero",
  "Basurero",
  "Carro",
  "Refrigerador",
  "Cocina",
  "Horno",
  "Campana",
];

/**
 * Nombres para elegir de un toque. Primero lo que la persona ya le puso a otro con el mismo número:
 * suele ser lo mismo en otra zona, pero no siempre, así que se ofrece y no se pone solo.
 */
export function suggestedNames(
  clues: readonly string[],
  pieces: readonly ImportPiece[],
  changes: Changes,
  list: CodeList | null = null,
): string[] {
  const numbers = new Set(clues.filter((clue) => CODE.test(clue)).map(numberOf));
  const said = new Map(
    changes.names.filter((item) => !item.ai).map((item) => [item.id, item.name]),
  );
  const same = pieces.flatMap((piece) => {
    const name = said.get(piece.id);
    const alike = piece.clues.some((clue) => CODE.test(clue) && numbers.has(numberOf(clue)));
    return name !== undefined && alike ? [name] : [];
  });
  const listed = clues.flatMap((clue) => listedName(clue, list) ?? []);
  return [...new Set([...listed, ...same.slice(-2).reverse(), ...USUAL])];
}
const numberOf = (code: string): string => code.replace(/^[A-Z]+/, "");

/** El plano como quedaría. Usa lo mismo que el servidor al crearlo. */
export function previewOf(reading: Reading, changes: Changes): Preview {
  const { ops, pieces } = corrected(reading, changes);
  const doubts = toReview(pieces, changes);
  const applied = apply(emptyDoc(), [...ops, ...doubtOps(ops, doubts)]);
  const doc = applied.ok ? applied.value : emptyDoc();
  const ai = new Set(changes.names.filter((item) => item.ai).map((item) => item.id));
  const explained = (piece: ImportPiece): ImportPiece =>
    ai.has(piece.id) ? { ...piece, why: "este nombre lo propuso la IA" } : piece;
  return {
    doc,
    // Las cotas del plano original ya están en el fondo: dibujarlas otra vez lo taparía.
    drawing: { ...planDrawing(doc), dims: [] },
    pieces: pieces.map(explained),
    doubts: doubts.map(explained),
    problem: applied.ok ? null : "Algo de lo que leí no calza. Pruebe leyendo solo una parte.",
  };
}

/** Tamaño total: "12,40 × 8,30 m". null: no hay nada dibujado. */
export function totalSize(drawing: Drawing): string | null {
  const shapes = drawing.walls.length > 0 ? drawing.walls : drawing.equipment;
  if (shapes.length === 0) return null;
  const box = boxOf(shapes.flatMap((item) => item.polygon));
  return `${metres(box.x1 - box.x0)} × ${metres(box.y1 - box.y0)} m`;
}

/** Por qué todavía no se puede crear el plano. null: se puede. */
export function blockedBy(
  reading: Reading | null,
  changes: Changes,
  preview: Pick<Preview, "pieces" | "problem"> | null,
  busy: boolean,
): string | null {
  if (busy) return "Espere a que termine de leer.";
  if (!reading || !preview) return "Todavía no he podido leer el archivo.";
  if (reading.status === "needs_scale") {
    return "Falta la escala: indique una medida que conozca.";
  }
  if (reading.status === "scanned") return "Esta página es una imagen: hay que leerla como foto.";
  if (reading.status === "empty") return "En esta página no hay un dibujo.";
  if (!scaleSettled(reading.scale, changes)) return "Falta confirmar la escala.";
  if (preview.problem) return preview.problem;
  if (preview.pieces.length > 0) return null;
  return reading.pieces.length === 0
    ? "No encontré nada que pueda pasar a plano. Pruebe con otra página o con solo una parte."
    : "No queda nada que poner en el plano.";
}

/** Una medida de obra: "3,2" y "3" son metros; "320", centímetros. */
export const typedLength = (text: string): TypedMeasure | null =>
  readMeasure(text, { current: 3000 });

export interface NameQuestion {
  id: string;
  clues: string[];
  w: number;
  d: number;
  room: string | null;
}

/** Lo que se le pregunta a la IA: equipos sin nombre claro que traen algún texto. */
export function nameQuestions(
  { doc, drawing, doubts }: Pick<Preview, "doc" | "drawing" | "doubts">,
  most = 60,
): NameQuestion[] {
  return doubts
    .flatMap((piece): NameQuestion[] => {
      const item = Object.hasOwn(doc.equipment, piece.id) ? doc.equipment[piece.id] : undefined;
      const clues = piece.clues
        .map((clue) => clue.trim().slice(0, 120))
        .filter((clue) => clue !== "" && clue !== UNNAMED)
        .slice(0, 12);
      if (piece.kind !== "equipment" || !item || clues.length === 0) return [];
      const { w, d } = item.footprint;
      return [{ id: piece.id, clues, w, d, room: roomAt(doc, drawing, item.position) }];
    })
    .slice(0, most);
}

function roomAt(doc: Doc, drawing: Drawing, at: Point): string | null {
  const room = drawing.rooms.find((item) => inside(at, item.polygon));
  if (!room) return null;
  const named =
    drawing.notes.find((note) => inside(note.at, room.polygon))?.text ??
    Object.values(doc.spaces).find((space) => inside(space.anchor, room.polygon))?.name;
  return named?.trim().slice(0, 120) || null;
}

/** El nombre de recinto que está bajo el dedo: es texto, no una pieza con figura. */
export function noteAt(drawing: Drawing, at: Point, textMm: number): string | null {
  const hit = drawing.notes.find(
    (note) =>
      Math.abs(note.at.x - at.x) <= Math.max(2, note.text.length * 0.32) * textMm &&
      at.y >= note.at.y - textMm * 1.5 &&
      at.y <= note.at.y + textMm * 2,
  );
  return hit?.id ?? null;
}
