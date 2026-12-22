import type { Dims } from "../../lib/library/types";
import { readField } from "../plan/measure-input";

/** Lo escrito en las tres casillas, en centímetros. */
export interface TypedDims {
  w: string;
  d: string;
  h: string;
}
export const NO_DIMS: TypedDims = { w: "", d: "", h: "" };

export const SIDES = [
  ["w", "Ancho"],
  ["d", "Fondo"],
  ["h", "Alto"],
] as const;

/** Lo mismo que acepta el servidor, mm. */
const MAX_MM = 15_000;

export const typedOf = (dims: Dims | null): TypedDims => {
  if (!dims) return NO_DIMS;
  const cm = (mm: number): string => String(mm / 10).replace(".", ",");
  return { w: cm(dims.w), d: cm(dims.d), h: cm(dims.h) };
};

export type ReadDims =
  { kind: "dims"; dims: Dims } | { kind: "empty" } | { kind: "wrong"; message: string };

/** Las tres medidas, o ninguna: con dos no se puede poner en el plano. */
export function readDims(typed: TypedDims, before: Dims | null): ReadDims {
  const blank = SIDES.filter(([side]) => typed[side].trim() === "");
  if (blank.length === SIDES.length) return { kind: "empty" };
  if (blank.length > 0) {
    const names = blank.map(([, name]) => name.toLowerCase()).join(" y ");
    return { kind: "wrong", message: `Falta: ${names}.` };
  }
  const dims = { w: 0, d: 0, h: 0 };
  for (const [side, name] of SIDES) {
    const mm = readField(typed[side], before?.[side] ?? null);
    const rounded = mm === null ? 0 : Math.round(mm);
    if (rounded < 1 || rounded > MAX_MM) {
      return { kind: "wrong", message: `Revise el ${name.toLowerCase()}: van centímetros.` };
    }
    dims[side] = rounded;
  }
  return { kind: "dims", dims };
}

export const sameDims = (a: Dims | null, b: Dims | null): boolean =>
  a === b || (a !== null && b !== null && a.w === b.w && a.d === b.d && a.h === b.h);
