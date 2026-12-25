import { convexContains, convexOverlap, EPS, type Point, rotateVec, sub } from "../geometry.ts";
import { compareText } from "../shared.ts";
import type { NormIssue } from "./issue.ts";
import {
  type Floor,
  type Gap,
  gapBetween,
  isElectric,
  isOpen,
  middle,
  type Obstacle,
  OPPOSITE,
  type Piece,
  rectIn,
  sideOf,
} from "./pieces.ts";
import type { Rule, RuleId, Rules } from "./rules.ts";

/** Más angosto que esto no es un pasillo: por ahí no se pasa, y lo avisa `validate`. */
export const PASSABLE_MM = 500;
/** Más juntos que esto, un pilar y un equipo están puestos juntos a propósito. */
const TOGETHER_MM = 150;
/** Dos máquinas se enfrentan si comparten al menos este ancho. */
const FACING_MM = 200;
/** Lo que se perdona en una medida: menos de lo que se nota en obra. */
export const SLACK_MM = 5;
/** Con un muro a menos de esto, el frente está mirando al muro. */
const AGAINST_WALL_MM = 100;
/** Lo que se descuenta a cada lado del frente: rozar un costado no estorba. */
const FRONT_GRAZE_MM = 50;

export interface Pair {
  a: Obstacle;
  b: Obstacle;
  gap: Gap;
}

/** Pasillos angostos, uno por pasillo: en una fila de equipos se dice solo lo más angosto. */
export function aisles(floor: Floor, rule: Rule): NormIssue[] {
  const pairs = passages(floor.obstacles, floor.obstacles, passable, rule.value_mm);
  return groupBySide(pairs).map((group) => {
    const [first] = group;
    const { a, b, gap } = first as Pair;
    return { rule: "aisle", ids: idsOf(group, a.id, b.id), at: middle(gap), mm: gap.mm };
  });
}

/** `validate` no compara equipos con pilares: ahí se avisa también lo que no deja pasar. */
const passable = (a: Obstacle, b: Obstacle): number =>
  (a.pillar && !b.wall && !b.pillar) || (b.pillar && !a.wall && !a.pillar)
    ? TOGETHER_MM
    : PASSABLE_MM;

/** Máquinas con menos paso entre ellas que el de la norma, de la más angosta a la más ancha. */
export function machinePairs(floor: Floor, rule: Rule): Pair[] {
  // Un lavavajillas bajo un mesón también es una máquina: se mide desde él y no desde el mesón.
  const machines = floor.pieces
    .filter(({ kind }) => rule.kinds.has(kind))
    .map(({ id, shape }): Obstacle => ({ id, shape, wall: false }));
  return passages(machines, floor.obstacles, () => PASSABLE_MM, rule.value_mm);
}

/** Un solo aviso para todo el plano: son muchos pasos y la norma es la misma. */
export function betweenMachines(all: readonly Pair[]): NormIssue[] {
  // En diagonal, de punta a punta, solo importa si además no cabe un pasillo.
  const pairs = all.filter(({ a, b }) => faces(a.shape, b.shape));
  const [first] = pairs;
  if (first === undefined) return [];
  const { a, b, gap } = first;
  return [{ rule: "between_machines", ids: idsOf(pairs, a.id, b.id), at: middle(gap), mm: gap.mm }];
}

/** Pares con un paso libre entre `from` y `to` mm, del más angosto al más ancho. */
function passages(
  items: readonly Obstacle[],
  between: readonly Obstacle[],
  from: (a: Obstacle, b: Obstacle) => number,
  to: number,
): Pair[] {
  const pairs: Pair[] = [];
  const boxes = items.map(({ shape }) => boxOf(shape));
  items.forEach((a, i) => {
    for (let j = i + 1; j < items.length; j += 1) {
      const b = items[j] as Obstacle;
      if (a.wall && b.wall) continue;
      // Las figuras nunca están más cerca que sus cajas: con las cajas lejos no hay qué medir. Sin
      // esto, un plano de cientos de equipos medía cada par y la mesa demoraba en abrir.
      if (apartBy(boxes[i] as Box, boxes[j] as Box) >= to - SLACK_MM) continue;
      const gap = gapBetween(a.shape, b.shape);
      if (gap.mm < from(a, b) || gap.mm >= to - SLACK_MM) continue;
      // El mesón que lleva adentro a uno de los dos no está entre ellos.
      const inside = ({ shape }: Obstacle, item: Obstacle): boolean =>
        convexContains(shape, item.shape);
      const hosts = between.filter((it) => inside(it, a) || inside(it, b));
      // Bajo un mismo mesón, uno al lado del otro: por ahí no pasa nadie.
      if (hosts.some((it) => inside(it, a) && inside(it, b))) continue;
      if (isOpen(gap, between, [a.id, b.id, ...hosts.map(({ id }) => id)])) {
        pairs.push({ a, b, gap });
      }
    }
  });
  return pairs.sort((x, y) => x.gap.mm - y.gap.mm || compareText(x.a.id + x.b.id, y.a.id + y.b.id));
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function boxOf(shape: readonly Point[]): Box {
  const xs = shape.map((p) => p.x);
  const ys = shape.map((p) => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

const apartBy = (a: Box, b: Box): number =>
  Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.y0 - b.y1, b.y0 - a.y1));

/** Junta los pares que dan al mismo pasillo: los que comparten una pieza por el mismo lado. */
function groupBySide(pairs: readonly Pair[]): Pair[][] {
  const groups: Array<{ keys: Set<string>; pairs: Pair[] }> = [];
  for (const pair of pairs) {
    const side = sideOf(sub(pair.gap.to, pair.gap.from));
    const keys = [`${pair.a.id}|${side}`, `${pair.b.id}|${OPPOSITE[side]}`];
    const same = groups.filter((group) => keys.some((key) => group.keys.has(key)));
    const [home = { keys: new Set<string>(), pairs: [] }, ...rest] = same;
    if (same.length === 0) groups.push(home);
    for (const other of rest) {
      other.keys.forEach((key) => home.keys.add(key));
      home.pairs.push(...other.pairs);
      groups.splice(groups.indexOf(other), 1);
    }
    keys.forEach((key) => home.keys.add(key));
    home.pairs.push(pair);
  }
  return groups.map((group) => group.pairs.sort((x, y) => x.gap.mm - y.gap.mm));
}

const idsOf = (pairs: readonly Pair[], ...first: string[]): string[] => [
  ...new Set([...first, ...pairs.flatMap(({ a, b }) => [a.id, b.id])]),
];

function faces(a: readonly Point[], b: readonly Point[]): boolean {
  const [from, to] = [a[0] as Point, a[1] as Point];
  const edge = sub(to, from);
  const deg = (Math.atan2(edge.y, edge.x) * 180) / Math.PI;
  const [p, q] = [rectIn(a, deg), rectIn(b, deg)];
  const shared = (low1: number, high1: number, low2: number, high2: number): number =>
    Math.min(high1, high2) - Math.max(low1, low2);
  return Math.max(shared(p.x0, p.x1, q.x0, q.x1), shared(p.y0, p.y1, q.y0, q.y1)) >= FACING_MM;
}

/** Dos clases de equipos que no van juntas. */
export function apart(floor: Floor, rule: Rule, id: RuleId, flame = false): NormIssue[] {
  const issues: NormIssue[] = [];
  const burns = (piece: Piece): boolean => !flame || !isElectric(piece);
  for (const a of floor.pieces.filter(({ kind }) => rule.kinds.has(kind))) {
    for (const b of floor.pieces.filter((it) => rule.against.has(it.kind) && burns(it))) {
      // Si se pisan ya lo dice `validate`: la distancia es lo de menos.
      if (a.id === b.id || convexOverlap(a.shape, b.shape)) continue;
      const gap = gapBetween(a.shape, b.shape);
      if (gap.mm >= rule.value_mm - SLACK_MM || !isOpen(gap, floor.walls)) continue;
      issues.push({ rule: id, ids: [a.id, b.id], at: middle(gap), mm: gap.mm });
    }
  }
  return issues;
}

/** Artefactos a gas pegados a un muro: un solo aviso. */
export function gasToWall(floor: Floor, rule: Rule): NormIssue[] {
  const near = floor.pieces
    .filter((piece) => rule.kinds.has(piece.kind) && !isElectric(piece))
    .flatMap((piece) => {
      const gaps = floor.walls
        .filter((wall) => !convexOverlap(piece.shape, wall.shape))
        .map((wall) => gapBetween(piece.shape, wall.shape))
        .filter((gap) => gap.mm < rule.value_mm - SLACK_MM)
        .sort((a, b) => a.mm - b.mm);
      return gaps[0] ? [{ id: piece.id, gap: gaps[0] }] : [];
    })
    .sort((a, b) => a.gap.mm - b.gap.mm);
  const [first] = near;
  if (first === undefined) return [];
  const ids = near.map(({ id }) => id);
  return [{ rule: "gas_wall", ids, at: middle(first.gap), mm: first.gap.mm }];
}

/** Lo que queda libre delante de una puerta. El frente es el lado `+y` del equipo. */
export function fronts(floor: Floor, rule: Rule, id: RuleId): NormIssue[] {
  return floor.pieces
    .filter(({ kind }) => rule.kinds.has(kind))
    .flatMap((piece): NormIssue[] => {
      const { position, rotation, footprint } = piece.item;
      const half = footprint.w / 2 - Math.min(FRONT_GRAZE_MM, footprint.w / 4);
      const face = footprint.d / 2;
      let nearest: { mm: number; item: Obstacle; x: number } | null = null;
      for (const item of floor.obstacles) {
        // El mesón que la lleva dentro no está delante.
        if (item.id === piece.id || convexOverlap(item.shape, piece.shape)) continue;
        const local = item.shape.map((p) => rotateVec(sub(p, position), -rotation));
        const seen = clipBand(local, half);
        if (seen.length === 0) continue;
        const low = Math.min(...seen.map((p) => p.y));
        const mm = low - face;
        if (mm < -EPS || (nearest !== null && mm >= nearest.mm)) continue;
        const edge = seen.filter((p) => p.y < low + 1).map((p) => p.x);
        nearest = { mm: Math.max(0, mm), item, x: (Math.min(...edge) + Math.max(...edge)) / 2 };
      }
      if (nearest === null || nearest.mm >= rule.value_mm - SLACK_MM) return [];
      const { mm, item, x } = nearest;
      const offset = rotateVec({ x, y: face + mm / 2 }, rotation);
      return [
        {
          rule: id,
          ids: [piece.id, item.id],
          at: { x: position.x + offset.x, y: position.y + offset.y },
          mm,
          ...(item.wall && mm < AGAINST_WALL_MM ? { backwards: true } : {}),
        },
      ];
    });
}

/** La parte de una figura convexa que cae en la franja |x| ≤ half. */
function clipBand(shape: readonly Point[], half: number): Point[] {
  const cut = (points: readonly Point[], limit: number, sign: 1 | -1): Point[] =>
    points.flatMap((p, i) => {
      const q = points[(i + 1) % points.length] as Point;
      const [pIn, qIn] = [sign * p.x <= limit, sign * q.x <= limit];
      const t = (sign * limit - p.x) / (q.x - p.x);
      const crossing = { x: sign * limit, y: p.y + (q.y - p.y) * t };
      return [...(pIn ? [p] : []), ...(pIn !== qIn ? [crossing] : [])];
    });
  return cut(cut(shape, half, 1), half, -1);
}

/** El pasillo de un par que ya se avisó por el frente de una puerta no se repite. */
export function withoutRepeated(issues: NormIssue[], rules: Rules): NormIssue[] {
  if (rules.aisle === undefined) return issues;
  const key = (ids: readonly string[]): string => ids.slice(0, 2).sort(compareText).join("|");
  const fronted = new Set(
    issues
      .filter(({ rule }) => rule === "oven_front" || rule === "fridge_front")
      .map(({ ids }) => key(ids)),
  );
  return issues.filter(
    ({ rule, ids }) => rule !== "aisle" || ids.length > 2 || !fronted.has(key(ids)),
  );
}
