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
import type { Rules } from "./rules.ts";
import { SLACK_MM } from "./spacing.ts";

/** Dos campanas a menos de esto trabajan como una sola. */
const JOINED_MM = 20;

/** Una campana, o varias unidas, en sus propios ejes. */
interface Canopy {
  ids: string[];
  deg: number;
  rect: Rect;
  /** Borde de abajo sobre el piso. Sin dato si alguna no lo dice. */
  base: number | undefined;
}

export function canopiesOf(hoods: readonly Piece[]): Canopy[] {
  const canopies: Canopy[] = [];
  for (const hood of hoods) {
    // En cuartos de vuelta los ejes son los mismos.
    const deg = ((hood.item.rotation % 90) + 90) % 90;
    let next: Canopy = {
      ids: [hood.id],
      deg,
      rect: rectIn(hood.shape, deg),
      base: hood.item.base_z,
    };
    for (let at = canopies.findIndex((it) => joined(it, next)); at >= 0;) {
      const other = canopies.splice(at, 1)[0] as Canopy;
      next = {
        ids: [...other.ids, ...next.ids],
        deg,
        rect: {
          x0: Math.min(other.rect.x0, next.rect.x0),
          y0: Math.min(other.rect.y0, next.rect.y0),
          x1: Math.max(other.rect.x1, next.rect.x1),
          y1: Math.max(other.rect.y1, next.rect.y1),
        },
        base:
          other.base === undefined || next.base === undefined
            ? undefined
            : Math.min(other.base, next.base),
      };
      at = canopies.findIndex((it) => joined(it, next));
    }
    canopies.push(next);
  }
  return canopies;
}

/** Unidas de punta a punta: mismo giro, mismo fondo y sin espacio entre ellas. */
function joined(a: Canopy, b: Canopy): boolean {
  if (Math.abs(a.deg - b.deg) > 0.5) return false;
  const near = (p: number, q: number): boolean => Math.abs(p - q) <= JOINED_MM;
  const [p, q] = [a.rect, b.rect];
  return (
    (near(p.y0, q.y0) && near(p.y1, q.y1) && (near(p.x1, q.x0) || near(q.x1, p.x0))) ||
    (near(p.x0, q.x0) && near(p.x1, q.x1) && (near(p.y1, q.y0) || near(q.y1, p.y0)))
  );
}

interface Edge {
  /** Hacia afuera, en los ejes de la campana. */
  out: Point;
  /** Cuánto sobresale la campana por ese lado. Negativo: el equipo queda afuera. */
  over: number;
  /** Medio del borde del equipo por ese lado, en los mismos ejes. */
  at: Point;
  /** Franja desde el borde del equipo hacia afuera. */
  strip: (depth: number) => Rect;
}

function edgesOf(hood: Rect, piece: Rect): Edge[] {
  const cx = (piece.x0 + piece.x1) / 2;
  const cy = (piece.y0 + piece.y1) / 2;
  const { x0, x1, y0, y1 } = piece;
  return [
    {
      out: { x: -1, y: 0 },
      over: x0 - hood.x0,
      at: { x: x0, y: cy },
      strip: (d) => ({ x0: x0 - d, x1: x0, y0: y0 + 1, y1: y1 - 1 }),
    },
    {
      out: { x: 1, y: 0 },
      over: hood.x1 - x1,
      at: { x: x1, y: cy },
      strip: (d) => ({ x0: x1, x1: x1 + d, y0: y0 + 1, y1: y1 - 1 }),
    },
    {
      out: { x: 0, y: -1 },
      over: y0 - hood.y0,
      at: { x: cx, y: y0 },
      strip: (d) => ({ x0: x0 + 1, x1: x1 - 1, y0: y0 - d, y1: y0 }),
    },
    {
      out: { x: 0, y: 1 },
      over: hood.y1 - y1,
      at: { x: cx, y: y1 },
      strip: (d) => ({ x0: x0 + 1, x1: x1 - 1, y0: y1, y1: y1 + d }),
    },
  ];
}

const shared = (a: Rect, b: Rect): number =>
  Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) *
  Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

export function hoodIssues(floor: Floor, rules: Rules): NormIssue[] {
  const canopies = canopiesOf(floor.hoods);
  const under = new Map<Canopy, Piece[]>(canopies.map((canopy) => [canopy, []]));
  const kinds = new Set([...(rules.hood_cover?.kinds ?? []), ...(rules.hood_missing?.kinds ?? [])]);
  const alone: Piece[] = [];
  for (const piece of floor.pieces.filter(({ kind }) => kinds.has(kind))) {
    const best = canopies
      .map((canopy) => ({ canopy, area: shared(canopy.rect, rectIn(piece.shape, canopy.deg)) }))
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

/** Lo que asoma y lo que apenas alcanza a cubrir, un aviso por lado. */
function cover(canopy: Canopy, pieces: Piece[], floor: Floor, rules: Rules): NormIssue[] {
  const kinds = rules.hood_cover?.kinds;
  const margin = rules.hood_overhang?.value_mm ?? 0;
  const found = pieces
    .filter(({ kind }) => kinds === undefined || kinds.has(kind))
    .flatMap((piece) =>
      edgesOf(canopy.rect, rectIn(piece.shape, canopy.deg)).map((edge, side) => ({
        id: piece.id,
        side,
        edge,
      })),
    );
  const issues: NormIssue[] = [];
  for (const side of [0, 1, 2, 3]) {
    const here = found
      .filter((item) => item.side === side)
      .sort((a, b) => a.edge.over - b.edge.over);
    const out = here.filter(({ edge }) => edge.over < -SLACK_MM);
    const tight = here.filter(
      ({ edge }) =>
        edge.over >= -SLACK_MM &&
        edge.over < margin - SLACK_MM &&
        // Contra un muro no hay lado abierto: la campana puede llegar a ras.
        !floor.walls.some((wall) =>
          convexOverlap(
            cornersOf(edge.strip(margin)).map((p) => outOf(canopy.deg, p)),
            wall.shape,
          ),
        ),
    );
    for (const [rule, list] of [
      ["hood_cover", out],
      ["hood_overhang", tight],
    ] as const) {
      const [worst] = list;
      if (worst === undefined || rules[rule] === undefined) continue;
      const { edge } = worst;
      // Lo que asoma se marca en el medio de lo que asoma, y nunca más allá del equipo.
      const back = rule === "hood_cover" ? edge.over / 2 : 0;
      const at = { x: edge.at.x + edge.out.x * back, y: edge.at.y + edge.out.y * back };
      issues.push({
        rule,
        ids: [...new Set([canopy.ids[0] as string, ...list.map(({ id }) => id), ...canopy.ids])],
        at: outOf(canopy.deg, at),
        mm: Math.max(0, Math.abs(edge.over)),
        side: sideOf(rotateVec(edge.out, canopy.deg)),
      });
    }
  }
  return issues;
}

function heights(canopy: Canopy, pieces: Piece[], rules: Rules): NormIssue[] {
  const { base, deg, rect } = canopy;
  if (base === undefined) return [];
  const issues: NormIssue[] = [];
  const at = outOf(deg, { x: (rect.x0 + rect.x1) / 2, y: (rect.y0 + rect.y1) / 2 });
  const low = rules.hood_floor;
  if (low && base < low.value_mm - SLACK_MM) {
    issues.push({ rule: "hood_floor", ids: [...canopy.ids], at, mm: base });
  }
  const tops = pieces.flatMap((piece) => {
    const { height, base_z: from = 0 } = piece.item;
    return height === undefined ? [] : [{ piece, gap: base - from - height }];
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
    const ids = [canopy.ids[0] as string, ...bad.map(({ piece }) => piece.id)];
    issues.push({ rule: id, ids, at: { ...worst.piece.item.position }, mm: worst.gap });
  }
  return issues;
}
