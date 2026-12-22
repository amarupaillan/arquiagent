import { Command, type Correction } from "@arquiagent/plan-contract";

import type { Example } from "../understand/prompt.ts";
import { likeness } from "./words.ts";

export interface SimilarQuery {
  org: string;
  surface: Correction["surface"];
  /** Tipos de las piezas seleccionadas. */
  types: readonly string[];
  said: string;
}

const TOP = 3;
/** Por debajo de esto las frases solo comparten una palabra suelta. */
const MIN_LIKENESS = 0.2;
const HALF_LIFE_DAYS = 60;
/** Lo que él corrigió enseña más que lo que salió bien a la primera; sin desenlace no enseña nada. */
const OUTCOME: Readonly<Record<Correction["outcome"], number>> = {
  corrected: 1,
  accepted: 0.8,
  answered: 0.8,
  undone: 0.5,
  pending: 0,
  abandoned: 0,
};

/**
 * Las correcciones que más se parecen: misma organización y misma superficie, y después tipo de
 * pieza, palabras, fecha y desenlace.
 */
export function rankSimilar(
  corrections: readonly Correction[],
  query: SimilarQuery,
  now: Date,
): Correction[] {
  return corrections
    .filter((item) => item.org_id === query.org && item.surface === query.surface)
    .flatMap((item) => {
      const words = likeness(item.asked.transcript ?? "", query.said);
      const outcome = OUTCOME[item.outcome];
      if (words < MIN_LIKENESS || outcome === 0) return [];
      const days = Math.max(0, now.getTime() - Date.parse(item.at)) / 86_400_000;
      const recency = 0.5 ** (days / HALF_LIFE_DAYS);
      const score =
        (0.4 * overlap(item.context.entity_types, query.types) + 0.4 * words + 0.2 * recency) *
        outcome;
      return [{ item, score }];
    })
    .sort((a, b) => b.score - a.score || b.item.at.localeCompare(a.item.at))
    .slice(0, TOP)
    .map(({ item }) => item);
}

function overlap(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 && b.length === 0) return 1;
  const all = new Set([...a, ...b]);
  const other = new Set(b);
  return new Set(a.filter((type) => other.has(type))).size / all.size;
}

/** La corrección, como ejemplo para la IA. null: no tiene nada que mostrar. */
export function toExample(correction: Correction): Example | null {
  const { outcome } = correction;
  if (!correction.asked.transcript || outcome === "pending" || outcome === "abandoned") return null;
  const understood = commandOf(correction.agent.command);
  const right = commandOf(correction.final?.command);
  if (!understood && !right) return null;
  if (outcome === "corrected" && !right) return null;
  return { said: correction.asked.transcript, understood, right, outcome };
}

/** La orden de plano guardada. null: no hay, o es de la escena 3D. */
export function commandOf(raw: unknown): Command | null {
  const parsed = Command.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
