import {
  distToSegment,
  dist,
  pathLength,
  segmentIntersection,
  selfIntersects,
  simplifyRdp,
  undirectedAngleDeg,
  type Pt,
} from "./geometry.ts";

export type ShapeKind =
  "dot" | "line" | "rectangle" | "closed" | "arc" | "cross" | "zigzag" | "unknown";

export interface InkStroke {
  id: string;
  points: Pt[];
}

export interface WallSegment {
  id: string;
  a: Pt;
  b: Pt;
}

export interface StrokeShape {
  strokeId: string;
  kind: ShapeKind;
  /** Puntos simplificados (RDP), en mm. */
  simplified: Pt[];
  /** Muros que cruza el trazo, con el punto de cruce. */
  crossesWalls: Array<{ wallId: string; at: Pt }>;
}

export interface Crossing {
  strokeIds: [string, string];
  at: Pt;
}

export interface PreclassifyResult {
  shapes: StrokeShape[];
  /** Cruces entre dos trazos distintos (p. ej. dos líneas que forman una cruz). */
  crossings: Crossing[];
}

const MIN_EPSILON_MM = 15;
const MAX_EPSILON_MM = 60;

/** Tolerancia de simplificación: 2 % de la diagonal del trazo, acotada. */
function epsilonFor(points: readonly Pt[]): number {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  const diag = Math.hypot(maxX - minX, maxY - minY);
  return Math.min(MAX_EPSILON_MM, Math.max(MIN_EPSILON_MM, diag * 0.02));
}

/** Máxima distancia de los puntos originales a la cuerda a-b. */
function maxDeviation(points: readonly Pt[], a: Pt, b: Pt): number {
  let worst = 0;
  for (const p of points) worst = Math.max(worst, distToSegment(p, a, b));
  return worst;
}

/** Ajuste de círculo por mínimos cuadrados (Kasa). Devuelve null si los puntos son colineales. */
function fitCircle(points: readonly Pt[]): { cx: number; cy: number; r: number } | null {
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  let sxz = 0;
  let syz = 0;
  let sz = 0;
  for (const p of points) {
    const z = p.x * p.x + p.y * p.y;
    sx += p.x;
    sy += p.y;
    sxx += p.x * p.x;
    syy += p.y * p.y;
    sxy += p.x * p.y;
    sxz += p.x * z;
    syz += p.y * z;
    sz += z;
  }
  const n = points.length;
  // Sistema 3x3 de (D, E, F) con x²+y² = D x + E y + F.
  const m = [
    [sxx, sxy, sx, sxz],
    [sxy, syy, sy, syz],
    [sx, sy, n, sz],
  ] as number[][];
  for (let col = 0; col < 3; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < 3; row += 1) {
      if (Math.abs(m[row]![col]!) > Math.abs(m[pivot]![col]!)) pivot = row;
    }
    if (Math.abs(m[pivot]![col]!) < 1e-9) return null;
    [m[col], m[pivot]] = [m[pivot]!, m[col]!];
    for (let row = 0; row < 3; row += 1) {
      if (row === col) continue;
      const factor = m[row]![col]! / m[col]![col]!;
      for (let k = col; k < 4; k += 1) m[row]![k] = m[row]![k]! - factor * m[col]![k]!;
    }
  }
  const D = m[0]![3]! / m[0]![0]!;
  const E = m[1]![3]! / m[1]![1]!;
  const F = m[2]![3]! / m[2]![2]!;
  const cx = D / 2;
  const cy = E / 2;
  const r2 = F + cx * cx + cy * cy;
  if (!(r2 > 0)) return null;
  return { cx, cy, r: Math.sqrt(r2) };
}

function isArc(points: readonly Pt[], epsilon: number): boolean {
  const circle = fitCircle(points);
  if (!circle) return false;
  const residual = Math.max(
    ...points.map((p) => Math.abs(dist(p, { x: circle.cx, y: circle.cy }) - circle.r)),
  );
  if (residual > epsilon) return false;
  // Barrido angular total: el arco debe abarcar al menos 30°.
  let sweep = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a0 = Math.atan2(points[i - 1]!.y - circle.cy, points[i - 1]!.x - circle.cx);
    const a1 = Math.atan2(points[i]!.y - circle.cy, points[i]!.x - circle.cx);
    let delta = a1 - a0;
    while (delta > Math.PI) delta -= 2 * Math.PI;
    while (delta < -Math.PI) delta += 2 * Math.PI;
    sweep += delta;
  }
  return Math.abs(sweep) >= Math.PI / 6;
}

function isRectangle(corners: readonly Pt[]): boolean {
  // `corners` son los vértices sin repetir el cierre: exactamente 4, con giros de ~90°.
  if (corners.length !== 4) return false;
  for (let i = 0; i < 4; i += 1) {
    const prev = corners[(i + 3) % 4]!;
    const cur = corners[i]!;
    const next = corners[(i + 1) % 4]!;
    const angle = undirectedAngleDeg(prev, cur, cur, next);
    if (Math.abs(angle - 90) > 15) return false;
  }
  return true;
}

function isZigzag(simplified: readonly Pt[]): boolean {
  if (simplified.length < 4) return false;
  let reversals = 0;
  let previousSign = 0;
  for (let i = 1; i < simplified.length - 1; i += 1) {
    const a = simplified[i - 1]!;
    const b = simplified[i]!;
    const c = simplified[i + 1]!;
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    const sharp = undirectedAngleDeg(a, b, b, c) < 120;
    const sign = Math.sign(cross);
    if (sharp && sign !== 0) {
      if (previousSign !== 0 && sign !== previousSign) reversals += 1;
      previousSign = sign;
    }
  }
  return reversals >= 2;
}

/** Clasifica un trazo sin IA. Orden: punto, línea, cerrado (rectángulo), cruz, zigzag, arco. */
export function classifyStroke(points: readonly Pt[]): { kind: ShapeKind; simplified: Pt[] } {
  if (points.length < 2) return { kind: "dot", simplified: points.map((p) => ({ ...p })) };
  const epsilon = epsilonFor(points);
  const simplified = simplifyRdp(points, epsilon);
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const length = pathLength(points);
  if (length < 50) return { kind: "dot", simplified };

  const closed = length > 0 && dist(first, last) < 0.1 * length;
  if (!closed && maxDeviation(points, first, last) <= epsilon) {
    return { kind: "line", simplified };
  }
  if (selfIntersects(simplified)) return { kind: "cross", simplified };
  if (closed) {
    const corners = simplified.slice(0, -1);
    return { kind: isRectangle(corners) ? "rectangle" : "closed", simplified };
  }
  if (isZigzag(simplified)) return { kind: "zigzag", simplified };
  if (isArc(points, epsilon)) return { kind: "arc", simplified };
  return { kind: "unknown", simplified };
}

function polylineSegments(points: readonly Pt[]): Array<[Pt, Pt]> {
  const out: Array<[Pt, Pt]> = [];
  for (let i = 1; i < points.length; i += 1) out.push([points[i - 1]!, points[i]!]);
  return out;
}

/**
 * Preclasifica los trazos de una intención: forma, muros cruzados y cruces entre trazos.
 * Determinista. No modifica el documento ni los trazos.
 */
export function preclassify(
  strokes: readonly InkStroke[],
  walls: readonly WallSegment[],
): PreclassifyResult {
  const shapes: StrokeShape[] = strokes.map((stroke) => {
    const { kind, simplified } = classifyStroke(stroke.points);
    const crossesWalls: StrokeShape["crossesWalls"] = [];
    for (const [a, b] of polylineSegments(simplified)) {
      for (const wall of walls) {
        const at = segmentIntersection(a, b, wall.a, wall.b);
        if (at) crossesWalls.push({ wallId: wall.id, at });
      }
    }
    return { strokeId: stroke.id, kind, simplified, crossesWalls };
  });

  const crossings: Crossing[] = [];
  for (let i = 0; i < shapes.length; i += 1) {
    for (let j = i + 1; j < shapes.length; j += 1) {
      for (const [a, b] of polylineSegments(shapes[i]!.simplified)) {
        for (const [c, d] of polylineSegments(shapes[j]!.simplified)) {
          const at = segmentIntersection(a, b, c, d);
          if (at) crossings.push({ strokeIds: [shapes[i]!.strokeId, shapes[j]!.strokeId], at });
        }
      }
    }
  }
  return { shapes, crossings };
}
