import { readFileSync } from "node:fs";

import type { Op } from "@arquiagent/ops-schema";
import { readPlan } from "@arquiagent/plan-contract";

import {
  apply,
  type ApplyOptions,
  type Doc,
  emptyDoc,
  type PlanError,
  type Result,
} from "../src/index.ts";

export const pt = (x: number, y: number) => ({ x, y });

/** Aplica ops sobre un documento vacío (o dado) y devuelve el documento; falla el test si hay error. */
export function build(ops: Op[], base: Doc = emptyDoc(), options?: ApplyOptions): Doc {
  const result = apply(base, ops, options);
  if (!result.ok) {
    throw new Error(`apply falló: ${result.error.code} ${result.error.message}`);
  }
  return result.value;
}

/** Devuelve el error de aplicar `ops`; falla si tuvo éxito. */
export function errorOf(ops: Op[], base: Doc = emptyDoc(), options?: ApplyOptions): PlanError {
  const result: Result<Doc> = apply(base, ops, options);
  if (result.ok) throw new Error("se esperaba un error y apply tuvo éxito");
  return result.error;
}

/** Documento con un muro horizontal de 4000 mm (w1) y una puerta de 900 mm en 500 mm (o1). */
export function corridorDoc(): Doc {
  return build([
    { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(4000, 0), thickness: 150, kind: "existing" },
    { op: "opening.add", id: "o1", wall_id: "w1", offset: 500, width: 900, type: "door" },
  ]);
}

/** Recinto cuadrado de 3000 mm de lado con muros w1..w4 (sentido horario). */
export function squareDoc(side = 3000): Doc {
  return build([
    { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(side, 0), thickness: 150 },
    { op: "wall.add", id: "w2", a: pt(side, 0), b: pt(side, side), thickness: 150 },
    { op: "wall.add", id: "w3", a: pt(side, side), b: pt(0, side), thickness: 150 },
    { op: "wall.add", id: "w4", a: pt(0, side), b: pt(0, 0), thickness: 150 },
  ]);
}

export const FIXTURE_NAMES = [
  "cocina-simple",
  "cocina-en-l",
  "comedor-boveda",
  "casino-isla",
] as const;

/** Plano de ejemplo del contrato. Cada llamada devuelve una copia nueva. */
export function fixture(name: (typeof FIXTURE_NAMES)[number]): Doc {
  const url = new URL(`../../plan-contract/fixtures/${name}.json`, import.meta.url);
  const read = readPlan(JSON.parse(readFileSync(url, "utf8")));
  if (!read.ok) throw new Error(`${name}: ${read.detail}`);
  return read.plan;
}
