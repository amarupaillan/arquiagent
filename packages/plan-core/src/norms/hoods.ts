import { convexOverlap, EPS, type Point, rotateVec } from "../geometry.ts";
import type { NormIssue } from "./issue.ts";
import {
  cornersOf,
  type Floor,
  isElectric,
  outOf,
  type Piece,
  type Rect,
  rectIn,
  sideOf,
} from "./pieces.ts";
import type { RuleId, Rules } from "./rules.ts";
import { SLACK_MM } from "./spacing.ts";

/** Dos campanas a menos de esto trabajan como una sola. */
const JOINED_MM = 20;

interface Hood {
  id: string;
  shape: readonly Point[];
  rect: Rect;
  /** Borde de abajo sobre el piso. */
  base: number | undefined;
}

/** Una campana, o varias unidas o traslapadas, en sus propios ejes. */
interface Canopy {
  deg: number;
  hoods: Hood[];
}

export function canopiesOf(pieces: readonly Piece[]): Canopy[] {
  let canopies: Canopy[] = [];
  for (const { id, item, shape } of pieces) {
    // En cuartos de vuelta los ejes son los mismos.
    const deg = ((item.rotation % 90) + 90) % 90;
    const same = canopies.filter((it) => {
      const turn = Math.abs(it.deg - deg);
      const rect = rectIn(shape, it.deg);
      return Math.min(turn, 90 - turn) <= 0.5 && it.hoods.some((other) => joined(other.rect, rect));
    });
    // Todo el grupo se mide con un solo giro: con dos, aunque se parezcan, las cajas se separan
    // mientras más lejos del origen esté la campana.
    const axes = same[0]?.deg ?? deg;
    const own = { id, shape, base: item.base_z };
    canopies = [
      ...canopies.filter((it) => !same.includes(it)),
      {
        deg: axes,
        hoods: [...same.flatMap((it) => it.hoods), own].map((hood) => ({
          ...hood,
          rect: rectIn(hood.shape, axes),
        })),
      },
    ];
  }
  return canopies;
}

/** Se tocan por un costado o se pisan. Punta con punta no basta. */
function joined(a: Rect, b: Rect): boolean {
  const x = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const y = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return Math.min(x, y) >= -JOINED_MM && Math.max(x, y) > JOINED_MM;
}

/** Los cuatro lados de un equipo, en los ejes de la campana: izquierda, derecha, arriba y abajo. */
const OUT: readonly Point[] = [
  { x: -1, y: 0 },
  { x: 1, y: 0 },
  { x: 0, y: -1 },
  { x: 0, y: 1 },
];

interface Edge {
  /** Cuánto sobresale la campana por ese lado. Negativo: el equipo queda afuera. */
  over: number;
  /** Medio de lo que falla, sobre el borde del equipo. */
  at: Point;
}

/** Una franja del equipo, a lo ancho o a lo largo, y cuánto la pasa la campana en cada punta. */
interface Lane {
  from: number;
  to: number;
  /** null: ahí no hay campana encima. */
  over: [number, number] | null;
}

function lanesOf(hoods: readonly Rect[], piece: Rect, axis: "x" | "y"): Lane[] {
  const [a0, a1, b0, b1] =
    axis === "x" ? (["x0", "x1", "y0", "y1"] as const) : (["y0", "y1", "x0", "x1"] as const);
  const cuts = [piece[b0], piece[b1], ...hoods.flatMap((hood) => [hood[b0], hood[b1]])]
    .filter((at) => at >= piece[b0] && at <= piece[b1])
    .sort((p, q) => p - q);
  return cuts.slice(1).flatMap((to, i): Lane[] => {
    const from = cuts[i] as number;
    if (to - from < 1) return [];
    const mid = (from + to) / 2;
    const runs: Array<[number, number]> = [];
    for (const hood of hoods
      .filter((it) => it[b0] <= mid && it[b1] >= mid)
      .sort((p, q) => p[a0] - q[a0])) {
      const last = runs.at(-1);
      if (last && hood[a0] <= last[1] + JOINED_MM) last[1] = Math.max(last[1], hood[a1]);
      else runs.push([hood[a0], hood[a1]]);
    }
    const under = ([low, high]: [number, number]): number =>
      Math.min(high, piece[a1]) - Math.max(low, piece[a0]);
    const [best] = runs.filter((run) => under(run) > EPS).sort((p, q) => under(q) - under(p));
    return [{ from, to, over: best ? [piece[a0] - best[0], best[1] - piece[a1]] : null }];
  });
}

/**
 * Lo que pasa la campana por cada lado de un equipo. Con campanas de distinto fondo, un rincón sin
 * cubrir se ve corto a lo ancho y a lo largo: se dice solo por donde falta menos.
 */
function edgesOf(hoods: readonly Rect[], piece: Rect): Edge[] {
  const rows = lanesOf(hoods, piece, "x");
  const columns = lanesOf(hoods, piece, "y");
  return OUT.map((out, side): Edge => {
    const end = (side % 2) as 0 | 1;
    const [lanes, across] = side < 2 ? [rows, columns] : [columns, rows];
    const edge = side < 2 ? (end ? piece.x1 : piece.x0) : end ? piece.y1 : piece.y0;
    const real = lanes.filter(({ over }) => {
      const short = over?.[end];
      if (short === undefined) return false;
      if (short >= 0) return true;
      const [low, high] = end ? [edge + short, edge] : [edge, edge - short];
      const cut = across.filter((lane) => lane.from < high - EPS && lane.to > low + EPS);
      return !cut.every((lane) => {
        const worst = lane.over ? Math.min(...lane.over) : -Infinity;
        return worst < -EPS && worst > short;
      });
    });
    const over = Math.min(Infinity, ...real.map((lane) => (lane.over as [number, number])[end]));
    const worst = real.filter((lane) => (lane.over as [number, number])[end] < over + 1);
    const along =
      (Math.min(...worst.map(({ from }) => from)) + Math.max(...worst.map(({ to }) => to))) / 2;
    return { over, at: out.x !== 0 ? { x: edge, y: along } : { x: along, y: edge } };
  });
}

/** Franja desde el borde del equipo hacia afuera. */
function strip({ x0, x1, y0, y1 }: Rect, side: number, depth: number): Rect {
  if (side === 0) return { x0: x0 - depth, x1: x0, y0: y0 + 1, y1: y1 - 1 };
  if (side === 1) return { x0: x1, x1: x1 + depth, y0: y0 + 1, y1: y1 - 1 };
  if (side === 2) return { x0: x0 + 1, x1: x1 - 1, y0: y0 - depth, y1: y0 };
  return { x0: x0 + 1, x1: x1 - 1, y0: y1, y1: y1 + depth };
}

const shared = (a: Rect, b: Rect): number =>
  Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) *
  Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

/** La campana del grupo que más cubre a un equipo. */
function hoodOver({ hoods }: Canopy, rect: Rect): Hood {
  return hoods.reduce((best, hood) =>
    shared(hood.rect, rect) > shared(best.rect, rect) + EPS ? hood : best,
  );
}

export function hoodIssues(floor: Floor, rules: Rules): NormIssue[] {
  const canopies = canopiesOf(floor.hoods);
  const under = new Map<Canopy, Piece[]>(canopies.map((canopy) => [canopy, []]));
  const kinds = new Set(
    [rules.hood_cover, rules.hood_short, rules.hood_missing].flatMap((rule) => [
      ...(rule?.kinds ?? []),
    ]),
  );
  const alone: Piece[] = [];
  for (const piece of floor.pieces.filter(({ kind }) => kinds.has(kind))) {
    const best = canopies
      .map((canopy) => {
        const rect = rectIn(piece.shape, canopy.deg);
        return { canopy, area: shared(hoodOver(canopy, rect).rect, rect) };
      })
      .filter(({ area }) => area > EPS)
      .sort((a, b) => b.area - a.area)[0];
    if (best) under.get(best.canopy)?.push(piece);
    else if (rules.hood_missing?.kinds.has(piece.kind)) alone.push(piece);
  }
  const issues: NormIssue[] = [];
  const [lonely] = alone;
  if (lonely) {
    const ids = alone.map(({ id }) => id);
    issues.push({ rule: "hood_missing", ids, at: { ...lonely.item.position } });
  }
  for (const canopy of canopies) {
    const pieces = under.get(canopy) ?? [];
    issues.push(...cover(canopy, pieces, floor, rules), ...heights(canopy, pieces, rules));
  }
  return issues;
}

/** La norma habla del ancho de lo que es a gas. El fondo, los hornos y lo eléctrico van aparte. */
function coverRule(piece: Piece, deg: number, side: number, rules: Rules): RuleId {
  const turn = (((piece.item.rotation - deg) % 180) + 180) % 180;
  const wide = turn > 45 && turn < 135 ? side >= 2 : side < 2;
  // Con la regla de la norma apagada, `kinds` no está: se decide igual por lo que es el equipo.
  const oven = piece.kind === "combi_oven" || piece.kind === "convection_oven";
  const cooks = rules.hood_cover ? rules.hood_cover.kinds.has(piece.kind) : !oven;
  return wide && cooks && !isElectric(piece) ? "hood_cover" : "hood_short";
}

/** Lo que asoma y lo que apenas alcanza a cubrir, un aviso por lado. */
function cover(canopy: Canopy, pieces: Piece[], floor: Floor, rules: Rules): NormIssue[] {
  const { deg } = canopy;
  const margin = rules.hood_overhang?.value_mm ?? 0;
  const rects = canopy.hoods.map(({ rect }) => rect);
  const found = pieces.flatMap((piece) => {
    const rect = rectIn(piece.shape, deg);
    return edgesOf(rects, rect).map((edge, side) => ({ piece, rect, side, edge }));
  });
  const issues: NormIssue[] = [];
  OUT.forEach((out, side) => {
    const here = found
      .filter((item) => item.side === side)
      .sort((a, b) => a.edge.over - b.edge.over);
    const short = here.filter(({ edge }) => edge.over < -SLACK_MM);
    const tight = here.filter(
      ({ edge, rect }) =>
        edge.over >= -SLACK_MM &&
        edge.over < margin - SLACK_MM &&
        // Contra un muro no hay lado abierto: la campana puede llegar a ras.
        !floor.walls.some((wall) =>
          convexOverlap(
            cornersOf(strip(rect, side, margin)).map((p) => outOf(deg, p)),
            wall.shape,
          ),
        ),
    );
    const by = (rule: RuleId) =>
      short.filter(
        ({ piece }) =>
          coverRule(piece, deg, side, rules) === rule && rules[rule]?.kinds.has(piece.kind),
      );
    for (const [rule, list] of [
      ["hood_cover", by("hood_cover")],
      ["hood_short", by("hood_short")],
      ["hood_overhang", tight],
    ] as const) {
      const [worst] = list;
      if (worst === undefined || rules[rule] === undefined) continue;
      const { edge, rect } = worst;
      // Lo que asoma se marca en el medio de lo que asoma, y nunca más allá del equipo.
      const back = rule === "hood_overhang" ? 0 : edge.over / 2;
      const at = { x: edge.at.x + out.x * back, y: edge.at.y + out.y * back };
      issues.push({
        rule,
        ids: [hoodOver(canopy, rect).id, ...list.map(({ piece }) => piece.id)],
        at: outOf(deg, at),
        mm: Math.max(0, Math.abs(edge.over)),
        side: sideOf(rotateVec(out, deg)),
      });
    }
  });
  return issues;
}

function heights(canopy: Canopy, pieces: Piece[], rules: Rules): NormIssue[] {
  const { deg, hoods } = canopy;
  const issues: NormIssue[] = [];
  const low = rules.hood_floor;
  if (low) {
    const hung = hoods
      .flatMap(({ id, rect, base }) => (base === undefined ? [] : [{ id, rect, base }]))
      .filter(({ base }) => base < low.value_mm - SLACK_MM)
      .sort((a, b) => a.base - b.base);
    const [lowest] = hung;
    if (lowest) {
      const { x0, x1, y0, y1 } = lowest.rect;
      const at = outOf(deg, { x: (x0 + x1) / 2, y: (y0 + y1) / 2 });
      issues.push({ rule: "hood_floor", ids: hung.map(({ id }) => id), at, mm: lowest.base });
    }
  }
  const tops = pieces.flatMap((piece) => {
    const hood = hoodOver(canopy, rectIn(piece.shape, deg));
    const { height, base_z: from = 0 } = piece.item;
    if (height === undefined || hood.base === undefined) return [];
    return [{ piece, hood: hood.id, gap: hood.base - from - height }];
  });
  for (const [id, wrong] of [
    ["hood_near", (gap: number, value: number) => gap < value - SLACK_MM],
    ["hood_far", (gap: number, value: number) => gap > value + SLACK_MM],
  ] as const) {
    const rule = rules[id];
    if (rule === undefined) continue;
    const bad = tops
      .filter(({ piece, gap }) => rule.kinds.has(piece.kind) && wrong(gap, rule.value_mm))
      .filter(({ piece }) => id !== "hood_near" || !isElectric(piece))
      .sort((a, b) => (id === "hood_near" ? a.gap - b.gap : b.gap - a.gap));
    const [worst] = bad;
    if (worst === undefined) continue;
    const ids = [worst.hood, ...bad.map(({ piece }) => piece.id)];
    issues.push({ rule: id, ids, at: { ...worst.piece.item.position }, mm: worst.gap });
  }
  return issues;
}
