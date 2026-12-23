import type { Drawing } from "@arquiagent/plan-core";

import { areaOf, type Point } from "../geometry";

/**
 * Calzar la foto del croquis con el plano: con cuatro esquinas conocidas se sabe dónde cae cualquier
 * punto del plano en la foto, aunque esté tomada de lado. Un croquis a mano no está a escala, así que
 * lo que se marca es aproximado.
 */

export type Four = readonly [Point, Point, Point, Point];

/** `photo`: en partes de la foto, de 0 a 1, para que valga con cualquier zoom. */
export interface Match {
  plan: Four;
  photo: Four;
}

/** De un punto del plano a uno de la foto. null: no cae en ninguna parte. */
export type ToPhoto = (p: Point) => Point | null;

/** Con más puntas, probar todas las combinaciones se nota. */
const MAX_CORNERS = 16;
/** Una figura más chica que esto en la foto es un toque repetido, no un recinto. */
const MIN_PART = 0.01;

/**
 * Las cuatro esquinas del plano que más separadas están: son las más fáciles de encontrar en el papel
 * y las que dan el calce más parejo. En orden alrededor. null: el plano no tiene cuatro.
 */
export function cornersToMatch(drawing: Drawing): Four | null {
  const around = hullOf(drawing.rooms.flatMap((room) => room.polygon));
  const step = Math.max(1, around.length / MAX_CORNERS);
  const points = Array.from(
    { length: Math.min(around.length, MAX_CORNERS) },
    (_, i) => around[Math.floor(i * step)] as Point,
  );
  let best: { four: Four; area: number } | null = null;
  for (let a = 0; a < points.length; a += 1)
    for (let b = a + 1; b < points.length; b += 1)
      for (let c = b + 1; c < points.length; c += 1)
        for (let d = c + 1; d < points.length; d += 1) {
          const four = [points[a], points[b], points[c], points[d]] as unknown as Four;
          const area = areaOf(four);
          if (area > (best?.area ?? 0) && isRound(four)) best = { four, area };
        }
  return best?.four ?? null;
}

/** null: esas cuatro marcas no pueden ser esas cuatro esquinas (cruzadas, o casi en línea). */
export function matchOf(plan: Four, photo: Four): Match | null {
  if (areaOf(photo) < MIN_PART || !isRound(photo)) return null;
  if (Math.sign(turnOf(plan)) !== Math.sign(turnOf(photo))) return null;
  const match = { plan, photo };
  return toPhoto(match) === null ? null : match;
}

export function toPhoto({ plan, photo }: Match): ToPhoto | null {
  // Los milímetros se llevan a números cercanos a 1: así las cuentas no pierden precisión.
  const [origin, size] = [plan[0], Math.sqrt(areaOf(plan)) || 1];
  const near = (p: Point): Point => ({ x: (p.x - origin.x) / size, y: (p.y - origin.y) / size });
  const rows = plan.flatMap((corner, i) => {
    const { x, y } = near(corner);
    const to = photo[i] as Point;
    return [
      [x, y, 1, 0, 0, 0, -x * to.x, -y * to.x, to.x],
      [0, 0, 0, x, y, 1, -x * to.y, -y * to.y, to.y],
    ];
  });
  const h = solve(rows);
  if (!h) return null;
  const [a, b, c, d, e, f, g, i] = h as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  return (p) => {
    const { x, y } = near(p);
    const depth = g * x + i * y + 1;
    // Pasado el horizonte de la foto, el punto aparecería del lado contrario.
    if (depth < 1e-3) return null;
    return { x: (a * x + b * y + c) / depth, y: (d * x + e * y + f) / depth };
  };
}

const crossOf = (o: Point, a: Point, b: Point): number =>
  (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

/** Hacia qué lado va la vuelta. */
const turnOf = (four: Four): number =>
  four.reduce((sum, p, i) => {
    const q = four[(i + 1) % 4] as Point;
    return sum + p.x * q.y - p.y * q.x;
  }, 0);

/** Las cuatro puntas doblan para el mismo lado, y ninguna está casi en línea con las vecinas. */
function isRound(four: Four): boolean {
  const flat = areaOf(four) * 0.05;
  const turns = four.map((p, i) =>
    crossOf(p, four[(i + 1) % 4] as Point, four[(i + 2) % 4] as Point),
  );
  return turns.every((turn) => turn > flat) || turns.every((turn) => turn < -flat);
}

function hullOf(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((p, q) => p.x - q.x || p.y - q.y);
  const half = (list: readonly Point[]): Point[] => {
    const line: Point[] = [];
    for (const p of list) {
      while (line.length > 1 && crossOf(line.at(-2) as Point, line.at(-1) as Point, p) <= 0) {
        line.pop();
      }
      line.push(p);
    }
    return line.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.toReversed())];
}

/** Eliminación de Gauss con pivote. Cada fila trae su resultado al final. */
function solve(rows: number[][]): number[] | null {
  const m = rows.map((row) => [...row]);
  const n = m.length;
  for (let col = 0; col < n; col += 1) {
    let top = col;
    for (let row = col + 1; row < n; row += 1) {
      if (Math.abs(m[row]![col]!) > Math.abs(m[top]![col]!)) top = row;
    }
    if (Math.abs(m[top]![col]!) < 1e-9) return null;
    [m[col], m[top]] = [m[top]!, m[col]!];
    for (let row = 0; row < n; row += 1) {
      if (row === col) continue;
      const times = m[row]![col]! / m[col]![col]!;
      for (let k = col; k <= n; k += 1) m[row]![k]! -= times * m[col]![k]!;
    }
  }
  return m.map((row, i) => row[n]! / row[i]!);
}

// ---------- Se recuerda en este equipo, por foto ----------

const keyOf = (photo: string): string => `mesa:croquis:${photo}`;

export function savedMatch(photo: string): Match | null {
  try {
    const kept: unknown = JSON.parse(window.localStorage.getItem(keyOf(photo)) ?? "null");
    if (typeof kept !== "object" || kept === null) return null;
    const { plan, photo: seen } = kept as Partial<Record<"plan" | "photo", unknown>>;
    return isFour(plan) && isFour(seen) ? matchOf(plan, seen) : null;
  } catch {
    return null;
  }
}

/** Sin lugar donde guardarlo vale igual mientras la pantalla siga abierta. */
export function saveMatch(photo: string, match: Match | null): void {
  try {
    if (match) window.localStorage.setItem(keyOf(photo), JSON.stringify(match));
    else window.localStorage.removeItem(keyOf(photo));
  } catch {
    // Navegación privada o sin espacio.
  }
}

const isFour = (value: unknown): value is Four =>
  Array.isArray(value) &&
  value.length === 4 &&
  value.every(
    (p: Partial<Point> | null) =>
      typeof p === "object" && p !== null && Number.isFinite(p.x) && Number.isFinite(p.y),
  );
