import type { Command } from "@arquiagent/plan-contract";

import type { PieceType } from "./types.ts";

export type Dimension = Extract<Command, { verb: "resize" }>["dimension"];
export interface Range {
  readonly min: number;
  readonly max: number;
}

/**
 * Entre qué medidas anda normalmente cada cosa, en mm. Solo sirve para leer un número sin unidad:
 * "90 de ancho" es 900 porque 90 mm no es el ancho de nada, y "300 de ancho" se pregunta porque hay
 * equipos de 30 cm y mesones de 3 m. No es el límite de lo que se puede construir (ver `check.ts`).
 */
const TYPICAL: Partial<Record<PieceType, Partial<Record<Dimension, Range>>>> = {
  equipment: {
    width: { min: 200, max: 3500 },
    depth: { min: 300, max: 1500 },
    height: { min: 300, max: 3000 },
  },
  opening: {
    width: { min: 300, max: 3000 },
    height: { min: 300, max: 3000 },
    sill: { min: 200, max: 2200 },
    head: { min: 1800, max: 3000 },
  },
  wall: {
    thickness: { min: 50, max: 600 },
    height: { min: 1500, max: 6000 },
    length: { min: 800, max: 20_000 },
  },
  soffit: {
    drop: { min: 100, max: 1200 },
    height: { min: 100, max: 1200 },
    width: { min: 100, max: 6000 },
    depth: { min: 100, max: 6000 },
    length: { min: 300, max: 10_000 },
  },
  element: {
    width: { min: 100, max: 1500 },
    depth: { min: 100, max: 1500 },
    height: { min: 100, max: 6000 },
    length: { min: 300, max: 10_000 },
  },
  space: { height: { min: 1800, max: 6000 } },
};

/** null: no hay costumbre conocida, así que un número sin unidad se lee como una distancia. */
export const typicalSize = (type: PieceType | undefined, dimension: Dimension): Range | null =>
  (type && TYPICAL[type]?.[dimension]) ?? null;
