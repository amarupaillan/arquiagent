/**
 * De las cotas leídas de un corte a una forma de cielo. Solo propone lo que las cotas dicen; si falta
 * una altura o hay dos para el mismo lugar, pregunta. Las alturas van desde el piso, en mm.
 */

export type Place = "left" | "middle" | "right";

export interface SectionReading {
  readonly heights: readonly {
    readonly at: Place;
    readonly mm: number;
    readonly cota: string;
    /** La misma altura medida en el dibujo, en sus unidades. */
    readonly drawn: number;
  }[];
  /** Las líneas rectas que cruzan el corte: su altura en cada extremo, en unidades del dibujo. */
  readonly lines: readonly (readonly [number, number])[];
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

type Height = SectionReading["heights"][number];

export function proposalFrom(reading: SectionReading): Proposal {
  const odd = reading.unreadable?.length ? ` No entendí «${reading.unreadable.join("», «")}».` : "";
  const ask = (text: string): Proposal => ({ kind: "question", text: `${text}${odd}` });
  const found: Partial<Record<Place, Height>> = {};
  for (const at of ["left", "middle", "right"] as const) {
    const there = reading.heights.filter((h) => h.at === at);
    const distinct = there.filter((h, i) => there.findIndex((o) => same(o.mm, h.mm)) === i);
    if (distinct.length > 1) {
      return ask(
        `${capital(NAME[at])} hay varias alturas (${distinct.map((h) => metres(h.mm)).join(" y ")}). ¿Cuál es la del cielo? Escríbala en el corte.`,
      );
    }
    if (distinct[0]) found[at] = distinct[0];
  }
  const { left, middle, right } = found;
  const cotas = reading.heights.map((h) => `${h.cota} ${NAME[h.at]}`).join(", ");
  const form = (proposed: Proposed): Proposal => ({
    kind: "form",
    form: proposed,
    cotas: `${cotas}.${odd}`,
  });
  /** ¿Hay una línea dibujada que vaya de una de estas alturas a la otra? */
  const joins = (a: Height, b: Height): boolean => {
    const slack = Math.max(a.drawn, b.drawn) * 0.005;
    return reading.lines.some(
      ([from, to]) => Math.abs(from - a.drawn) <= slack && Math.abs(to - b.drawn) <= slack,
    );
  };

  const known = [left, middle, right].filter((h) => h !== undefined);
  const [first] = known;
  if (!first) {
    return ask(
      "No encontré cotas de altura desde el piso. ¿Qué altura tiene el cielo? Escríbala en el corte.",
    );
  }
  if (left && right && !middle && !same(left.mm, right.mm)) {
    return !reading.curved && joins(left, right)
      ? form({ kind: "slope", from: left.mm, to: right.mm })
      : ask(
          `A la izquierda mide ${metres(left.mm)} y a la derecha ${metres(right.mm)}, pero no veo una línea de cielo que vaya de una a otra. ¿Qué forma es y qué alturas tiene?`,
        );
  }
  if (left && middle && right) {
    if (!same(left.mm, right.mm)) {
      return ask(
        "Los dos lados tienen alturas distintas y además hay una al medio. ¿Qué forma es?",
      );
    }
    if (same(middle.mm, left.mm)) return form({ kind: "flat", h: left.mm });
    if (middle.mm < left.mm) return ask("Al medio es más bajo que a los lados. ¿Qué forma es?");
    // Una línea pareja de lado a lado: el cielo es plano y la del medio es otra cosa.
    if (!reading.curved && joins(left, right)) {
      return ask(
        `Hay un cielo parejo a ${metres(left.mm)} y al medio una cota de ${metres(middle.mm)}. ¿Cuál es la forma del cielo?`,
      );
    }
    return form({ kind: reading.curved ? "vault" : "gable", from: left.mm, top: middle.mm });
  }
  // Plano: todo lo acotado mide lo mismo y hay una línea pareja a esa altura.
  if (!reading.curved && known.every((h) => same(h.mm, first.mm)) && joins(first, first)) {
    return form({ kind: "flat", h: first.mm });
  }
  if (left && right) {
    return ask(`Los dos lados miden ${metres(left.mm)}. ¿Qué altura hay al medio?`);
  }
  if (!left && !right) {
    return ask(`Al medio mide ${metres(first.mm)}. ¿Cuánto mide a los lados?`);
  }
  return ask(
    left
      ? "Falta la altura a la derecha. ¿Cuánto mide?"
      : "Falta la altura a la izquierda. ¿Cuánto mide?",
  );
}

const same = (a: number, b: number): boolean => Math.abs(a - b) < SAME;

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
