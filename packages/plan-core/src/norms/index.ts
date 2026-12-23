import { completeDoc, type Doc } from "../doc.ts";
import { hoodIssues } from "./hoods.ts";
import type { NormIssue } from "./issue.ts";
import { floorOf } from "./pieces.ts";
import { KITCHEN_RULES, type Rules } from "./rules.ts";
import {
  aisles,
  apart,
  betweenMachines,
  fronts,
  gasToWall,
  PASSABLE_MM,
  SLACK_MM,
  withoutRepeated,
} from "./spacing.ts";

/**
 * Revisa el plano contra las reglas de `rules/cocina.json`. Solo avisa: no cambia ni bloquea nada, y
 * no dice que un plano cumpla una norma. Sin IA: el mismo plano da siempre lo mismo.
 */
export function reviewNorms(source: Doc, rules: Rules = KITCHEN_RULES): NormIssue[] {
  const floor = floorOf(completeDoc(source));
  const { aisle, between_machines, hot_wet, hot_cold, fryer_flame, gas_wall } = rules;
  const issues = [
    ...hoodIssues(floor, rules),
    ...(aisle ? aisles(floor, aisle) : []),
    ...(rules.oven_front ? fronts(floor, rules.oven_front, "oven_front") : []),
    ...(rules.fridge_front ? fronts(floor, rules.fridge_front, "fridge_front") : []),
    ...(fryer_flame ? apart(floor, fryer_flame, "fryer_flame", true) : []),
    ...(hot_wet ? apart(floor, hot_wet, "hot_wet") : []),
    ...(hot_cold ? apart(floor, hot_cold, "hot_cold") : []),
    ...(gas_wall ? gasToWall(floor, gas_wall) : []),
    // Lo más angosto que el pasillo mínimo ya se avisó.
    ...(between_machines
      ? betweenMachines(floor, between_machines, aisle ? aisle.value_mm - SLACK_MM : PASSABLE_MM)
      : []),
  ];
  return withoutRepeated(issues, rules);
}

/** Campanas sin su altura: sobre ellas no se puede revisar cuánto cuelgan. */
export const hoodsWithoutHeight = (doc: Doc): string[] =>
  floorOf(completeDoc(doc))
    .hoods.filter(({ item }) => item.base_z === undefined)
    .map(({ id }) => id);
