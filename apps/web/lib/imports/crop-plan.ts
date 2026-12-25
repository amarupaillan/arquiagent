import type { Op } from "@arquiagent/ops-schema";

import { UNNAMED } from "./changes.ts";
import type { Reading } from "./contract.ts";

/**
 * Qué se le muestra a la IA de un plano ya leído: solo las zonas donde quedó algo sin clasificar, con
 * cada duda numerada. No llama a nadie.
 */
type Point = [number, number];
type Box = [number, number, number, number];

export interface Doubt {
  /** La pieza, o la pregunta (`code:K200`) si es un texto sin pieza. */
  id: string;
  /** Lo escrito, si es un texto. */
  text: string | null;
  /** En unidades del trazo. Uno solo: el lugar de un texto. */
  points: Point[];
  w: number | null;
  d: number | null;
}
export interface Crop {
  id: string;
  box: Box;
  /** En orden: la primera es la 1. */
  doubts: Doubt[];
  /** Los textos que se alcanzan a ver. */
  written: string[];
  /** Los nombres de lo que ya se leyó ahí. */
  known: string[];
}
export interface CropOrder {
  trace: Pick<Reading["trace"], "paths" | "texts">;
  walls: Point[][];
  crops: Array<{ id: string; box: Box; marks: Array<{ n: number; points: Point[] }> }>;
}

const CELL_MM = 7_000;
const AROUND_MM = 1_500;
const SMALLEST_MM = 4_000;
export const DOUBTS_MAX = 12;
const WRITTEN_MAX = 60;

type Placed = Extract<Op, { op: "equipment.place" }>;

function corners({ position, rotation, footprint }: Placed, k: number): Point[] {
  const { w, d } = footprint ?? { w: 600, d: 600 };
  const [cos, sin] = [Math.cos((rotation * Math.PI) / 180), Math.sin((rotation * Math.PI) / 180)];
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([a = 0, b = 0]) => [
    (position.x + ((a * w) / 2) * cos - ((b * d) / 2) * sin) / k,
    (position.y + ((a * w) / 2) * sin + ((b * d) / 2) * cos) / k,
  ]);
}

const middle = (points: readonly Point[]): Point => [
  points.reduce((sum, [x]) => sum + x, 0) / points.length,
  points.reduce((sum, [, y]) => sum + y, 0) / points.length,
];

/** Lo que las reglas dejaron sin saber qué es. */
export function doubtsOf(reading: Reading): Doubt[] {
  const k = reading.scale?.mm_per_unit;
  if (!k) return [];
  const placed = new Map(
    reading.ops.flatMap((op) => (op.op === "equipment.place" && op.id ? [[op.id, op]] : [])),
  );
  const figures = reading.pieces.flatMap((piece): Doubt[] => {
    const op = placed.get(piece.id);
    if (piece.kind !== "equipment" || piece.name !== UNNAMED || !op) return [];
    const { w = null, d = null } = op.footprint ?? {};
    return [{ id: piece.id, text: null, points: corners(op, k), w, d }];
  });
  // Un texto repetido vale por uno: la respuesta sirve para todos.
  const texts = reading.questions.flatMap(({ kind, subject, at }): Doubt[] =>
    at[0] ? [{ id: `${kind}:${subject}`, text: subject, points: [at[0]], w: null, d: null }] : [],
  );
  return [...figures, ...texts];
}

/** Reparte las dudas en recortes. Si son más de `max`, quedan fuera los que menos tienen. */
export function planCrops(reading: Reading, max: number): { crops: Crop[]; left: number } {
  const k = reading.scale?.mm_per_unit;
  const doubts = doubtsOf(reading);
  if (!k || doubts.length === 0) return { crops: [], left: 0 };
  const cells = new Map<string, Doubt[]>();
  for (const doubt of doubts) {
    const [x, y] = middle(doubt.points);
    const base = `${Math.floor((y * k) / CELL_MM)}:${Math.floor((x * k) / CELL_MM)}`;
    let key = base;
    for (let part = 1; (cells.get(key)?.length ?? 0) >= DOUBTS_MAX; part += 1)
      key = `${base}:${part}`;
    cells.set(key, [...(cells.get(key) ?? []), doubt]);
  }
  // Primero donde hay más figuras sin nombre: un texto suelto molesta menos.
  const weight = (group: readonly Doubt[]): number =>
    group.reduce((sum, { text }) => sum + (text === null ? 3 : 1), 0);
  const groups = [...cells.values()].sort((a, b) => weight(b) - weight(a));
  const names = new Map(reading.pieces.map((piece) => [piece.id, piece.name]));
  const crops = groups.slice(0, max).map((group, index): Crop => {
    const box = around(group, k);
    const seen = ([x, y]: Point): boolean =>
      x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3];
    const known = reading.ops.flatMap((op) => {
      if (op.op !== "equipment.place" || !op.id) return [];
      const name = names.get(op.id);
      if (!name || name === UNNAMED) return [];
      return seen([op.position.x / k, op.position.y / k]) ? [name] : [];
    });
    const written = reading.trace.texts.filter(({ x, y }) => seen([x, y])).map(({ text }) => text);
    return {
      id: `z${index + 1}`,
      box,
      doubts: group,
      written: [...new Set(written)].slice(0, WRITTEN_MAX),
      known: [...new Set(known)].slice(0, WRITTEN_MAX),
    };
  });
  return { crops, left: groups.slice(max).reduce((sum, group) => sum + group.length, 0) };
}

function around(group: readonly Doubt[], k: number): Box {
  const xs = group.flatMap(({ points }) => points.map(([x]) => x));
  const ys = group.flatMap(({ points }) => points.map(([, y]) => y));
  const span = (values: number[]): Point => {
    const [low, high] = [Math.min(...values), Math.max(...values)];
    const half = Math.max((high - low) / 2 + AROUND_MM / k, SMALLEST_MM / k / 2);
    return [(low + high) / 2 - half, (low + high) / 2 + half];
  };
  const [x0, x1] = span(xs);
  const [y0, y1] = span(ys);
  return [x0, y0, x1, y1];
}

export function cropOrder(reading: Reading, crops: readonly Crop[]): CropOrder {
  const k = reading.scale?.mm_per_unit ?? 1;
  const walls = reading.ops.flatMap((op): Point[][] => {
    if (op.op !== "wall.add") return [];
    const { a, b, thickness } = op;
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const [nx, ny] = [
      (-(b.y - a.y) / length) * (thickness / 2),
      ((b.x - a.x) / length) * (thickness / 2),
    ];
    return [
      [
        [(a.x + nx) / k, (a.y + ny) / k],
        [(b.x + nx) / k, (b.y + ny) / k],
        [(b.x - nx) / k, (b.y - ny) / k],
        [(a.x - nx) / k, (a.y - ny) / k],
      ],
    ];
  });
  return {
    trace: { paths: reading.trace.paths, texts: reading.trace.texts },
    walls,
    crops: crops.map(({ id, box, doubts }) => ({
      id,
      box,
      marks: doubts.map(({ points }, index) => ({ n: index + 1, points })),
    })),
  };
}
