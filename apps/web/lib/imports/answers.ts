import type { Op } from "@arquiagent/ops-schema";

import type { Answer, Changes } from "./changes.ts";
import { codesOf } from "./code-names.ts";
import type { ImportPiece, LooseText, Reading } from "./contract.ts";

/** Lo escrito en la planta que el lector no supo a qué unir, y lo que contestó la persona. */

type Lot = Pick<Reading, "ops" | "pieces">;

export const questionKey = ({ kind, subject }: Pick<LooseText, "kind" | "subject">): string =>
  `${kind}:${subject}`;

/** Lo que nadie ha contestado todavía. */
export function openQuestions(
  { questions }: Pick<Reading, "questions">,
  { answers }: Pick<Changes, "answers">,
): LooseText[] {
  const done = new Set(answers.map((answer) => answer.question));
  return questions.filter((question) => !done.has(questionKey(question)));
}

/**
 * Las preguntas que hay que hacer aparte. Un código que también está en un equipo por revisar ya se
 * pregunta ahí: sería la misma duda dos veces.
 */
export function apartFrom(
  questions: readonly LooseText[],
  doubts: readonly ImportPiece[],
): LooseText[] {
  const asked = new Set(doubts.map((piece) => codesOf(piece).join("+")));
  return questions.filter(({ kind, subject }) => kind !== "code" || !asked.has(subject));
}

/** Medida de un equipo que no estaba dibujado. Es inventada: queda por revisar. */
const GUESS_MM = 600;

/** Una pieza que nació de una respuesta, y no del dibujo. */
export const isMade = (id: string): boolean => /^q\d+-\d+$/.test(id);

/** Los equipos que la persona nombró al contestar, a propósito o porque el texto era su nombre. */
export function namedByAnswer(
  { questions }: Pick<Reading, "questions">,
  answers: readonly Answer[],
): Set<string> {
  return new Set(
    answers.flatMap((answer) => {
      const index = questions.findIndex((question) => questionKey(question) === answer.question);
      const question = questions[index];
      if (!question || (answer.name === null && question.kind === "code")) return [];
      if (answer.as === "piece") return answer.ids;
      return question.at.map((_, place) => madeId(index, place));
    }),
  );
}
const madeId = (question: number, place: number): string => `q${question + 1}-${place + 1}`;

/** Suma las respuestas a lo leído. La que no calza con ninguna pregunta se salta. */
export function answered(
  { ops, pieces, questions, scale }: Lot & Pick<Reading, "questions" | "scale">,
  answers: readonly Answer[],
): Lot {
  if (answers.length === 0 || !scale) return { ops, pieces };
  const lot: Lot = { ops: [...ops], pieces: [...pieces] };
  const used = new Set(pieces.map((piece) => piece.id));
  for (const answer of answers) {
    const index = questions.findIndex((question) => questionKey(question) === answer.question);
    const question = questions[index];
    if (!question || answer.as === "nothing") continue;
    if (answer.as === "piece") {
      tie(lot, question, answer);
      continue;
    }
    question.at.forEach(([x, y], place) => {
      const id = madeId(index, place);
      if (used.has(id)) return;
      used.add(id);
      const position = { x: x * scale.mm_per_unit, y: y * scale.mm_per_unit };
      const [op, piece] =
        answer.as === "note"
          ? written(id, position, question)
          : missing(id, position, question, answer.name);
      lot.ops.push(op);
      lot.pieces.push(piece);
    });
  }
  return lot;
}

/** Es de un equipo que ya está: un texto le da el nombre; un código se suma a sus pistas. */
function tie(lot: Lot, { kind, subject }: LooseText, { ids, name }: Answer): void {
  const chosen = new Set(ids);
  const names = new Map<string, string>();
  lot.pieces = lot.pieces.map((piece) => {
    if (piece.kind !== "equipment" || !chosen.has(piece.id)) return piece;
    const clues = [
      ...new Set(kind === "code" ? [subject, ...piece.clues] : [...piece.clues, subject]),
    ];
    const given = name ?? (kind === "text" ? sentence(subject) : null);
    if (given === null) {
      const label = piece.name === "Equipo" ? codeName(subject) : piece.name;
      names.set(piece.id, label);
      return { ...piece, name: label, clues };
    }
    names.set(piece.id, given);
    return { ...piece, name: given, clues, sure: "read", why: "" };
  });
  lot.ops = lot.ops.map((op) => {
    const label = op.op === "equipment.place" ? names.get(op.id ?? "") : undefined;
    return op.op === "equipment.place" && label !== undefined ? { ...op, label } : op;
  });
}

function written(
  id: string,
  position: { x: number; y: number },
  { subject }: LooseText,
): [Op, ImportPiece] {
  return [
    { op: "note.add", id, text: subject, position },
    { id, kind: "room", name: subject, sure: "read", why: "", clues: [] },
  ];
}

function missing(
  id: string,
  position: { x: number; y: number },
  { kind, subject }: LooseText,
  given: string | null,
): [Op, ImportPiece] {
  const name = given ?? (kind === "code" ? codeName(subject) : sentence(subject));
  return [
    {
      op: "equipment.place",
      id,
      label: name,
      position,
      rotation: 0,
      footprint: { w: GUESS_MM, d: GUESS_MM },
    },
    {
      id,
      kind: "equipment",
      name,
      sure: "assumed",
      why: "No encontré su dibujo: le puse 60 × 60 cm. Revise su medida y su lugar.",
      clues: [subject],
    },
  ];
}

const codeName = (code: string): string => `Equipo ${code}`;
/** "MICROONDAS" → "Microondas". Lo que lleva números es una sigla: queda igual. */
const sentence = (text: string): string => {
  const low = text === text.toUpperCase() && !/\d/.test(text) ? text.toLowerCase() : text;
  return low.charAt(0).toUpperCase() + low.slice(1);
};
