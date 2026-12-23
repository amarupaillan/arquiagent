import { comparePlans, type Doc } from "@arquiagent/plan-core";

import { compareFinishes } from "./finishes";
import { type ComparedKind, KINDS, LOOK } from "./kinds";

/** Un cambio de la lista, con el número que lleva en el plano y en la maqueta. */
export interface Entry {
  n: number;
  kind: ComparedKind;
  text: string;
  before: string[];
  after: string[];
}

export interface Comparison {
  entries: Entry[];
  /** "5 cambios: 2 agregados, 1 quitado y 2 movidos". */
  headline: string;
  /** Lo que hay que saber para leer bien la lista. */
  notes: string[];
}

export function comparisonOf(before: Doc, after: Doc): Comparison {
  const { changes, minor } = comparePlans(before, after);
  const entries: Entry[] = [
    ...changes.map(({ kind, text, before: old, after: now }) => ({
      kind,
      text,
      before: old,
      after: now,
    })),
    ...compareFinishes(before, after).map(({ ids, text }) => ({
      kind: "material" as const,
      text,
      before: ids,
      after: ids,
    })),
  ].map((entry, index) => ({ n: index + 1, ...entry }));
  return {
    entries,
    headline: headlineOf(entries),
    notes: minor ? ["También cambiaron cotas, notas o datos internos, que no se listan."] : [],
  };
}

const countOf = ({ before, after }: Entry): number => Math.max(before.length, after.length, 1);

function headlineOf(entries: readonly Entry[]): string {
  const total = entries.reduce((sum, entry) => sum + countOf(entry), 0);
  if (total === 0) return "No cambió nada a la vista";
  const parts = KINDS.flatMap((kind) => {
    const count = entries
      .filter((entry) => entry.kind === kind)
      .reduce((sum, entry) => sum + countOf(entry), 0);
    return count === 0 ? [] : [`${count} ${count === 1 ? LOOK[kind].one : LOOK[kind].many}`];
  });
  const list =
    parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} y ${parts.at(-1)}`;
  return `${total} ${total === 1 ? "cambio" : "cambios"}: ${list}`;
}
