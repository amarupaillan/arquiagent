import { z } from "zod";

import type { Dims } from "./types.ts";

/**
 * El dibujo de un equipo visto desde arriba. Milímetros, con el origen en su centro y el frente hacia +y
 * (abajo en la pantalla), igual que un `Equipment` del plano con `rotation` 0. Ver
 * docs/partes/simbolo-2d.md.
 */
export const PlanSymbol = z.strictObject({
  v: z.literal(1),
  w: z.number().positive(),
  d: z.number().positive(),
  /** Trazos rectos: x, y, x, y… */
  lines: z.array(z.array(z.number()).min(4)).min(1).max(20_000),
});
export type PlanSymbol = z.infer<typeof PlanSymbol>;

/** Lo que saca `cad_worker.equipment` de un dibujo: sus vistas, en unidades del archivo. */
export const Views = z.object({
  /** Milímetros por unidad. null: el archivo no lo dice. */
  unit: z.number().positive().nullable(),
  views: z.array(
    z.object({ w: z.number(), d: z.number(), lines: z.array(z.array(z.number()).min(4)) }),
  ),
});
export type Views = z.infer<typeof Views>;
type View = Views["views"][number];

/** Cuartos de vuelta hacia la derecha. */
export const Turn = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);
export type Turn = z.infer<typeof Turn>;

/** Lo que puede apartarse cada lado de las medidas del equipo. Más que eso, es otro equipo u otra vista. */
export const SYMBOL_SLACK_MM = 30;
/** Un archivo que dice milímetros puede venir en centímetros, y uno que no dice nada, en cualquiera. */
const UNITS = [1, 10, 25.4, 304.8, 1000];

export const fitsSymbol = (size: { w: number; d: number }, dims: Pick<Dims, "w" | "d">): boolean =>
  Math.abs(size.w - dims.w) <= SYMBOL_SLACK_MM && Math.abs(size.d - dims.d) <= SYMBOL_SLACK_MM;

const turned = ({ w, d }: { w: number; d: number }, turn: Turn): { w: number; d: number } =>
  turn % 2 === 0 ? { w, d } : { w: d, d: w };

/** Milímetros por unidad con que la vista calza con el equipo. null: no calza con ninguna. */
export function unitFor(view: View, unit: number | null, turn: Turn, dims: Dims): number | null {
  const { w, d } = turned(view, turn);
  const all = unit === null ? UNITS : [unit, ...UNITS];
  return all.find((mm) => fitsSymbol({ w: w * mm, d: d * mm }, dims)) ?? null;
}

/** La única vista que puede ser la de arriba según las medidas. null: ninguna, o más de una. */
export function likelyView(
  { unit, views }: Views,
  dims: Dims,
): { view: number; turn: Turn } | null {
  const upright = views.flatMap((view, at) =>
    unitFor(view, unit, 0, dims) === null ? [] : [{ view: at, turn: 0 as Turn }],
  );
  const lying = views.flatMap((view, at) =>
    unitFor(view, unit, 1, dims) === null ? [] : [{ view: at, turn: 1 as Turn }],
  );
  const found = upright.length > 0 ? upright : lying;
  return found.length === 1 ? found[0]! : null;
}

const tenth = (value: number): number => Math.round(value * 10) / 10 + 0;

export function symbolOf(view: View, mm: number, turn: Turn): PlanSymbol {
  const { w, d } = turned(view, turn);
  const [cos, sin] = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ][turn] as [number, number];
  return {
    v: 1,
    w: tenth(w * mm),
    d: tenth(d * mm),
    lines: view.lines.map((line) => {
      const out: number[] = [];
      for (let i = 0; i + 1 < line.length; i += 2) {
        const [x, y] = [line[i]! * mm, line[i + 1]! * mm];
        out.push(tenth(x * cos - y * sin), tenth(x * sin + y * cos));
      }
      return out;
    }),
  };
}

/** Los trazos como un `d` de SVG. */
export const pathOf = (lines: readonly (readonly number[])[]): string =>
  lines
    .map((line) => {
      const points: string[] = [];
      for (let i = 0; i + 1 < line.length; i += 2) points.push(`${line[i]} ${line[i + 1]}`);
      return `M${points.join("L")}`;
    })
    .join("");
