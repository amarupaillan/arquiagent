import {
  type Doc,
  KITCHEN_RULES,
  type NormIssue,
  reviewNorms,
  type Rules,
  type Side,
} from "@arquiagent/plan-core";

import { distanceText } from "./format";
import type { Finding } from "./review";

const SIDES: Record<Side, string> = {
  left: "el lado izquierdo",
  right: "el lado derecho",
  top: "el lado de arriba",
  bottom: "el lado de abajo",
};

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
const listed = (names: readonly string[]): string =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} y ${names.at(-1)}`;

/** Lo que no calza con las reglas de `packages/plan-core/rules/cocina.json`, dicho en simple. */
export function normFindings(
  doc: Doc,
  the: (id: string) => string,
  rules: Rules = KITCHEN_RULES,
): Finding[] {
  return reviewNorms(doc, rules).flatMap((issue) => {
    const rule = rules[issue.rule];
    if (!rule) return [];
    const { ids, at } = issue;
    const text = textOf(issue, ids.map(the), distanceText(rule.value_mm));
    const between = rules.between_machines;
    const more =
      issue.machines && between
        ? ` Son dos máquinas: si pasa gente entre ellas, la norma pide ${distanceText(between.value_mm)}.`
        : "";
    return [{ level: "norm" as const, text: capital(text) + more, ids, at, source: rule.source }];
  });
}

function textOf(issue: NormIssue, names: string[], min: string): string {
  const [first = "una pieza", second = "otra pieza"] = names;
  const mm = distanceText(issue.mm ?? 0);
  const side = issue.side ? SIDES[issue.side] : "un lado";
  // En las campanas, la primera es la campana y las demás, lo que tiene debajo.
  const below = [...new Set(names.slice(1))];
  switch (issue.rule) {
    case "aisle":
      return `el pasillo entre ${first} y ${second} es de ${mm}. Lo mínimo son ${min}.`;
    case "between_machines":
      return `entre ${first} y ${second} quedan ${mm}. Si pasa gente entre máquinas, la norma pide ${min}.${
        issue.ids.length > 2 ? " Hay otros pasos así: están marcados." : ""
      }`;
    case "hot_wet":
    case "hot_cold":
      return `${first} está a ${mm} de ${second}. Se recomiendan ${min} o más.`;
    case "fryer_flame":
      return `${first} está a ${mm} de la llama de ${second}. Se recomiendan ${min} o más.`;
    case "gas_wall":
      return `${listed(names)}: a menos de ${min} del muro. Si es a gas y el muro se puede quemar, sepárelo.`;
    case "hood_cover":
    case "hood_short":
      return `${first} no cubre completo ${listed(below)}: quedan ${mm} afuera por ${side}.`;
    case "hood_overhang":
      return `${first} sobresale ${mm} de ${listed(below)} por ${side}. Se recomiendan ${min}.`;
    case "hood_missing":
      return `sin campana encima: ${listed(names)}. Confirme si la necesita.`;
    case "hood_floor":
      return `${first} cuelga a ${mm} del piso. Se recomiendan ${min} para no golpearse.`;
    case "hood_near":
      return `${first} queda a ${mm} de ${second}. Lo mínimo sobre quemadores a gas son ${min}.`;
    case "hood_far":
      return `${first} queda a ${mm} de ${second}. Se recomienda ${min} como máximo para que aspire bien.`;
    case "oven_front":
    case "fridge_front":
      return issue.backwards
        ? `${first} tiene el frente contra ${second}. Revise hacia dónde abre.`
        : `frente a ${first} quedan ${mm}, hasta ${second}. Para abrir la puerta se recomiendan ${min}.`;
  }
}
