import type { Stroke } from "../../lib/ink/strokes";

/**
 * Mano SINTÉTICA: imita a una persona mayor con lápiz (lenta, con temblor, que se pasa en las
 * esquinas). No son trazos reales; sirve para comparar versiones y encontrar órdenes equivocadas.
 */
export type Pt = { x: number; y: number };
export type Random = () => number;

/** mulberry32: la misma semilla da siempre los mismos trazos. */
export function random(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const between = (r: Random, from: number, to: number): number => from + (to - from) * r();
export const pick = <T>(r: Random, list: readonly T[]): T =>
  list[Math.min(list.length - 1, Math.floor(r() * list.length))] as T;

/** El iPad muestra 132 px de CSS por pulgada: 5,2 px por milímetro de vidrio. */
export const PX_PER_GLASS_MM = 132 / 25.4;
export const glass = (mm: number): number => mm * PX_PER_GLASS_MM;

export interface Hand {
  r: Random;
  pxPerMm: number;
  /** Temblor de punta a punta, en mm de vidrio: de 1 a 3. */
  tremorMm: number;
  now: number;
  count: number;
}

export const hand = (seed: number, pxPerMm: number, tremor: [number, number] = [1, 3]): Hand => {
  const r = random(seed);
  return { r, pxPerMm, tremorMm: between(r, tremor[0], tremor[1]), now: 0, count: 0 };
};

const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Dibuja una línea quebrada (mm del plano) con esa mano. */
export function draw(h: Hand, path: readonly Pt[], options: { sharp?: boolean } = {}): Stroke {
  const { r, pxPerMm } = h;
  h.now += h.count === 0 ? 0 : between(r, 250, 700);
  const aim = glass(1);
  let route = path.map((p) => ({ x: p.x * pxPerMm, y: p.y * pxPerMm }));
  // Puntería: cada quiebre cae cerca, no justo.
  route = route.map((p, index) => {
    const end = index === 0 || index === route.length - 1;
    const miss = options.sharp && !end ? aim * 0.4 : end ? aim : aim * 0.5;
    return { x: p.x + between(r, -miss, miss), y: p.y + between(r, -miss, miss) };
  });
  // Se pasa en las esquinas marcadas.
  route = route.flatMap((p, index) => {
    const before = route[index - 1];
    const after = route[index + 1];
    if (!before || !after) return [p];
    const a = dist(before, p);
    const b = dist(p, after);
    if (a < glass(4) || b < glass(4)) return [p];
    const turn =
      ((p.x - before.x) * (after.x - p.x) + (p.y - before.y) * (after.y - p.y)) / (a * b);
    if (turn > 0.7) return [p];
    const over = between(r, 0, glass(1.5)) / a;
    return [{ x: p.x + (p.x - before.x) * over, y: p.y + (p.y - before.y) * over }];
  });
  // Gancho al apoyar o al levantar.
  const first = route[0] as Pt;
  const last = route.at(-1) as Pt;
  const hook = (p: Pt): Pt => ({
    x: p.x + between(r, -1, 1) * glass(1.2),
    y: p.y + between(r, -1, 1) * glass(1.2),
  });
  if (r() < 0.3) route.unshift(hook(first));
  if (r() < 0.3) route.push(hook(last));

  const speed = between(r, 110, 320) / 1000;
  const step = 1000 / 120;
  const half = (h.tremorMm * PX_PER_GLASS_MM) / 2;
  const wave = (amplitude: number, hz: number): ((t: number) => number) => {
    const phase = between(r, 0, 2 * Math.PI);
    return (t) => amplitude * Math.sin((2 * Math.PI * hz * t) / 1000 + phase);
  };
  const waves = (): ((t: number) => number) => {
    const slow = wave(half * 0.6, between(r, 0.6, 1.6));
    const fast = wave(half * 0.4, between(r, 4, 9));
    return (t) => slow(t) + fast(t);
  };
  const shakeX = waves();
  const shakeY = waves();
  const press = between(r, 0.2, 0.6);
  const points: Array<{ x: number; y: number; p: number; t: number }> = [];
  const t0 = h.now;
  const put = (p: Pt): void => {
    const t = h.now - t0;
    points.push({
      x: (p.x + shakeX(t)) / pxPerMm,
      y: (p.y + shakeY(t)) / pxPerMm,
      p: Math.min(1, Math.max(0.02, press * Math.min(1, t / 80) + between(r, -0.05, 0.05))),
      t: h.now,
    });
    h.now += step;
  };
  for (let i = 0; i < 4; i += 1) put(route[0] as Pt);
  route.forEach((p, index) => {
    const from = route[index - 1];
    if (!from) return;
    const n = Math.max(1, Math.round(dist(from, p) / (speed * step)));
    for (let i = 1; i <= n; i += 1) {
      put({ x: from.x + ((p.x - from.x) * i) / n, y: from.y + ((p.y - from.y) * i) / n });
    }
  });
  h.count += 1;
  return { id: `t${h.count}`, pointer: "pen", points };
}

export const arc = (
  center: Pt,
  rx: number,
  ry: number,
  fromDeg: number,
  sweepDeg: number,
): Pt[] => {
  const n = Math.max(6, Math.round(Math.abs(sweepDeg) / 9));
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = ((fromDeg + (sweepDeg * i) / n) * Math.PI) / 180;
    return { x: center.x + rx * Math.cos(a), y: center.y + ry * Math.sin(a) };
  });
};

/** Punta de flecha en `tip`, que llega con dirección `angleDeg`. `arm` en mm del plano. */
export const headOf = (tip: Pt, angleDeg: number, arm: number, open = 32): [Pt, Pt] => {
  const at = (deg: number): Pt => ({
    x: tip.x - arm * Math.cos((deg * Math.PI) / 180),
    y: tip.y - arm * Math.sin((deg * Math.PI) / 180),
  });
  return [at(angleDeg - open), at(angleDeg + open)];
};

// ---------- Letra ----------

/** Letras de imprenta y ligadas, en una caja de 1 × 1 con y hacia abajo. Un arreglo por trazo. */
const LETTERS: Record<string, Pt[][]> = Object.fromEntries(
  Object.entries({
    a: ["85,30 40,25 15,60 35,95 70,85 85,35 85,95"],
    c: ["80,30 40,25 15,60 40,95 82,85"],
    d: ["80,40 40,35 15,65 40,95 80,80 82,0 82,95"],
    e: ["18,62 80,58 60,28 25,40 18,75 50,97 82,82"],
    h: ["20,0 20,95 25,50 60,35 78,55 78,95"],
    i: ["50,35 50,95", "50,10 54,13"],
    m: ["10,95 12,35 14,55 32,35 45,50 46,95 47,55 65,35 82,50 84,95"],
    n: ["20,95 20,35 24,55 55,33 78,52 78,95"],
    o: ["55,30 22,42 18,75 45,96 78,80 80,48 55,30"],
    r: ["25,95 25,35 28,55 50,35 72,38"],
    s: ["75,35 40,28 28,48 65,65 68,88 25,92"],
    t: ["45,5 45,85 65,95", "20,35 75,35"],
    v: ["15,35 48,95 82,35"],
    0: ["50,5 20,30 20,75 50,97 80,70 80,30 50,5"],
    1: ["30,25 55,5 55,97"],
    2: ["20,25 50,5 78,28 60,60 18,95 85,95"],
    5: ["78,5 30,5 25,45 60,42 80,68 55,97 20,88"],
    7: ["18,8 82,8 42,97"],
    9: ["75,30 45,8 22,32 45,55 74,35 74,97"],
  }).map(([letter, strokes]) => [
    letter,
    strokes.map((line) =>
      line.split(" ").map((pair) => {
        const [x = 0, y = 0] = pair.split(",").map(Number);
        return { x: x / 100, y: y / 100 };
      }),
    ),
  ]),
);

/** Escribe una palabra. `at` es su esquina de arriba a la izquierda y `size` el alto, en mm del plano. */
export function write(h: Hand, word: string, at: Pt, size: number, joined: boolean): Stroke[] {
  const place = (index: number, p: Pt): Pt => ({
    x: at.x + (index * 0.72 + p.x * 0.62) * size,
    y: at.y + p.y * size,
  });
  const letters = [...word].map((letter) => LETTERS[letter] ?? []);
  if (joined) {
    const main = letters.flatMap((strokes, index) =>
      (strokes[0] ?? []).map((p) => place(index, p)),
    );
    return [draw(h, main, { sharp: true })];
  }
  return letters.flatMap((strokes, index) =>
    strokes.map((line) => {
      const result = draw(
        h,
        line.map((p) => place(index, p)),
        { sharp: true },
      );
      return result;
    }),
  );
}
