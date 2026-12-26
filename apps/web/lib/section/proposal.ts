/**
 * De las cotas leídas de un corte a una forma de cielo. Solo propone lo que las cotas dicen; si falta
 * una altura o hay dos para el mismo lugar, pregunta. Las alturas van desde el piso, en mm.
 */

export type Place = "left" | "middle" | "right";

export interface SectionReading {
  readonly heights: readonly { readonly at: Place; readonly mm: number; readonly cota: string }[];
  /** Hay una línea de cielo horizontal de lado a lado. */
  readonly flat: boolean;
  /** Hay una curva arriba. */
  readonly curved: boolean;
  /** Cotas que no se entendieron. */
  readonly unreadable?: readonly string[];
}

export type Proposed =
  | { kind: "flat"; h: number }
  | { kind: "slope"; from: number; to: number }
  | { kind: "gable" | "vault"; from: number; top: number };

export type Proposal =
  { kind: "form"; form: Proposed; cotas: string } | { kind: "question"; text: string };

/** Dos alturas que difieren menos que esto son la misma. */
const SAME = 5;

const NAME: Record<Place, string> = {
  left: "a la izquierda",
  middle: "al medio",
  right: "a la derecha",
};

const metres = (mm: number): string => `${(mm / 1000).toFixed(2).replace(".", ",")} m`;

export function proposalFrom(reading: SectionReading): Proposal {
  const ask = (text: string): Proposal => ({ kind: "question", text });
  const found: Partial<Record<Place, number>> = {};
  for (const at of ["left", "middle", "right"] as const) {
    const there = reading.heights.filter((h) => h.at === at).map((h) => h.mm);
    const distinct = there.filter((mm, i) => there.findIndex((o) => Math.abs(o - mm) < SAME) === i);
    if (distinct.length > 1) {
      return ask(
        `${capital(NAME[at])} hay varias alturas (${distinct.map(metres).join(" y ")}). ¿Cuál es la del cielo? Escríbala en el corte.`,
      );
    }
    if (distinct[0] !== undefined) found[at] = distinct[0];
  }
  const { left, middle, right } = found;
  const cotas = reading.heights.map((h) => `${h.cota} ${NAME[h.at]}`).join(", ");
  const form = (proposed: Proposed): Proposal => ({ kind: "form", form: proposed, cotas });
  const same = (a: number, b: number): boolean => Math.abs(a - b) < SAME;

  if (left === undefined && middle === undefined && right === undefined) {
    const odd = reading.unreadable?.length
      ? ` No entendí «${reading.unreadable.join("», «")}».`
      : "";
    return ask(
      `No encontré cotas de altura desde el piso.${odd} ¿Qué altura tiene el cielo? Escríbala en el corte.`,
    );
  }
  if (left !== undefined && right !== undefined && middle === undefined) {
    if (!same(left, right)) return form({ kind: "slope", from: left, to: right });
    return reading.flat && !reading.curved
      ? form({ kind: "flat", h: left })
      : ask(`Los dos lados miden ${metres(left)}. ¿Qué altura hay al medio?`);
  }
  const side = left ?? right;
  if (middle !== undefined && left !== undefined && right !== undefined) {
    if (!same(left, right)) {
      return ask(
        "Los dos lados tienen alturas distintas y además hay una al medio. ¿Qué forma es?",
      );
    }
    if (same(middle, left)) return form({ kind: "flat", h: left });
    if (middle < left) return ask("Al medio es más bajo que a los lados. ¿Qué forma es?");
    return form({ kind: reading.curved ? "vault" : "gable", from: left, top: middle });
  }
  const only = (side ?? middle) as number;
  if (reading.flat && !reading.curved && (side === undefined || middle === undefined)) {
    return form({ kind: "flat", h: only });
  }
  if (side === undefined) return ask(`Al medio mide ${metres(only)}. ¿Cuánto mide a los lados?`);
  return ask(
    left === undefined
      ? "Falta la altura a la izquierda. ¿Cuánto mide?"
      : "Falta la altura a la derecha. ¿Cuánto mide?",
  );
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
