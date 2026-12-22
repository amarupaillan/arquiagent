/**
 * Nombres de los equipos en la pantalla: siempre legibles y sin taparse.
 *
 * El PDF y el DXF usan las posiciones de `plan-core` (`placeLabels`), pensadas para una hoja impresa.
 * En la pantalla del iPad, con el plano entero a la vista, esa letra queda de 8 o 9 px. Aquí se
 * agranda hasta un mínimo legible y, si ya no cabe dentro del equipo o pisa a otro nombre, se saca
 * afuera con una línea guía. Solo cambia lo que se ve en la pantalla, no el plano.
 */

type Point = { x: number; y: number };
type Box = { x0: number; y0: number; x1: number; y1: number };

export interface LabelInput {
  id: string;
  label: string;
  polygon: readonly Point[];
  overhead: boolean;
  /** Tamaño que propone `plan-core`, mm. */
  size?: number;
}

export interface PlacedLabel {
  id: string;
  lines: string[];
  /** Alto de letra, mm. */
  size: number;
  /** Centro del texto. */
  at: Point;
  /** Línea guía desde el borde del equipo hasta el texto, si quedó afuera. */
  leader: [Point, Point] | null;
  /** Giro en grados; los que acomoda esta función van siempre derechos. */
  angle?: number;
}

/** Ancho medio de una letra de la familia angosta del plano, respecto de su alto. */
const LETTER = 0.56;
const LINE = 1.15;

export function labelBox(label: PlacedLabel): Box {
  const { width, height } = measure(label.lines, label.size);
  return {
    x0: label.at.x - width / 2,
    y0: label.at.y - height / 2,
    x1: label.at.x + width / 2,
    y1: label.at.y + height / 2,
  };
}

/**
 * Pone cada nombre donde se lea: dentro del equipo si cabe, o afuera, cerca y sin pisar muros ni
 * otros nombres. Los equipos colgados (campanas) ceden el lugar a los de abajo.
 */
export function layoutLabels(
  items: readonly LabelInput[],
  walls: ReadonlyArray<readonly Point[]>,
  minSize: number,
): PlacedLabel[] {
  const wallBoxes = walls.filter(isRectangular).map(boxOf);
  const itemBoxes = new Map(items.map((item) => [item.id, boxOf(item.polygon)]));
  const order = [...items].sort(
    (p, q) =>
      Number(p.overhead) - Number(q.overhead) ||
      area(itemBoxes.get(p.id)!) - area(itemBoxes.get(q.id)!),
  );
  const taken: Box[] = [];
  const placed = new Map<string, PlacedLabel>();

  for (const item of order) {
    const own = itemBoxes.get(item.id)!;
    const size = Math.max(item.size ?? 0, minSize);
    const others = items.filter((other) => other.id !== item.id).map((o) => itemBoxes.get(o.id)!);
    let best: { label: PlacedLabel; cost: number } | null = null;

    for (const lines of wraps(item.label)) {
      const { width, height } = measure(lines, size);
      for (const spot of spots(own, width, height, size)) {
        const box = {
          x0: spot.at.x - width / 2,
          y0: spot.at.y - height / 2,
          x1: spot.at.x + width / 2,
          y1: spot.at.y + height / 2,
        };
        const inside = contains(own, box);
        let cost = spot.distance + (inside ? 0 : size * 3) + (lines.length - 1) * size * 0.4;
        for (const other of taken) cost += overlap(box, other) * 1000;
        for (const wall of wallBoxes) cost += overlap(box, wall) * 50;
        for (const other of others) cost += overlap(box, other) * 8;
        if (!inside && overlap(box, own) > 0) cost += overlap(box, own) * 8;
        if (best === null || cost < best.cost) {
          best = {
            cost,
            label: {
              id: item.id,
              lines,
              size,
              at: spot.at,
              leader: inside ? null : leaderOf(own, box),
            },
          };
        }
      }
    }
    if (best === null) continue;
    taken.push(labelBox(best.label));
    placed.set(item.id, best.label);
  }
  return items.flatMap((item) => {
    const label = placed.get(item.id);
    return label ? [label] : [];
  });
}

/** Una, dos o tres líneas, cortando entre palabras de modo que queden parejas. */
function wraps(label: string): string[][] {
  const words = label.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [[""]];
  const options: string[][] = [[words.join(" ")]];
  for (let count = 2; count <= Math.min(3, words.length); count += 1) {
    options.push(balanced(words, count));
  }
  return options;
}

function balanced(words: readonly string[], count: number): string[] {
  const total = words.join(" ").length;
  const target = total / count;
  const lines: string[] = [];
  let current: string[] = [];
  words.forEach((word, index) => {
    const left = words.length - index;
    const linesLeft = count - lines.length;
    const next = [...current, word].join(" ");
    if (current.length > 0 && next.length > target * 1.15 && left >= linesLeft - 1) {
      lines.push(current.join(" "));
      current = [word];
    } else {
      current.push(word);
    }
  });
  if (current.length > 0) lines.push(current.join(" "));
  return lines;
}

function measure(lines: readonly string[], size: number): { width: number; height: number } {
  const longest = Math.max(...lines.map((line) => line.length));
  return { width: longest * size * LETTER + size * 0.4, height: lines.length * size * LINE };
}

/** Lugares posibles: el centro del equipo y, afuera, sus cuatro lados y esquinas, cada vez más lejos. */
function spots(
  own: Box,
  width: number,
  height: number,
  size: number,
): Array<{ at: Point; distance: number }> {
  const cx = (own.x0 + own.x1) / 2;
  const cy = (own.y0 + own.y1) / 2;
  const list: Array<{ at: Point; distance: number }> = [{ at: { x: cx, y: cy }, distance: 0 }];
  for (const ring of [0.5, 1.6, 3]) {
    const gap = size * ring;
    const above = own.y0 - gap - height / 2;
    const below = own.y1 + gap + height / 2;
    const left = own.x0 - gap - width / 2;
    const right = own.x1 + gap + width / 2;
    const step = size * ring * 1.2;
    list.push(
      { at: { x: cx, y: above }, distance: step },
      { at: { x: cx, y: below }, distance: step },
      { at: { x: left, y: cy }, distance: step * 1.1 },
      { at: { x: right, y: cy }, distance: step * 1.1 },
      { at: { x: left, y: above }, distance: step * 1.4 },
      { at: { x: right, y: above }, distance: step * 1.4 },
      { at: { x: left, y: below }, distance: step * 1.4 },
      { at: { x: right, y: below }, distance: step * 1.4 },
    );
  }
  return list;
}

/** Del punto del texto más cercano al equipo, al borde del equipo. */
function leaderOf(own: Box, box: Box): [Point, Point] {
  const cx = (box.x0 + box.x1) / 2;
  const cy = (box.y0 + box.y1) / 2;
  const from = { x: clamp(cx, own.x0, own.x1), y: clamp(cy, own.y0, own.y1) };
  const to = { x: clamp(from.x, box.x0, box.x1), y: clamp(from.y, box.y0, box.y1) };
  return [from, to];
}

const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));

function boxOf(polygon: readonly Point[]): Box {
  const xs = polygon.map((p) => p.x);
  const ys = polygon.map((p) => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

const area = (box: Box): number => (box.x1 - box.x0) * (box.y1 - box.y0);

function overlap(a: Box, b: Box): number {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return w > 0 && h > 0 ? (w * h) / 10_000 : 0;
}

/** Con un margen chico, para que el texto no toque las líneas del equipo. */
function contains(outer: Box, inner: Box): boolean {
  const pad = Math.min(outer.x1 - outer.x0, outer.y1 - outer.y0) * 0.04;
  return (
    inner.x0 >= outer.x0 + pad &&
    inner.x1 <= outer.x1 - pad &&
    inner.y0 >= outer.y0 + pad &&
    inner.y1 <= outer.y1 - pad
  );
}

/** Un muro en diagonal tiene una caja enorme y vacía: solo cuentan los muros derechos. */
function isRectangular(polygon: readonly Point[]): boolean {
  const box = boxOf(polygon);
  let doubled = 0;
  polygon.forEach((a, index) => {
    const b = polygon[(index + 1) % polygon.length]!;
    doubled += a.x * b.y - b.x * a.y;
  });
  const real = Math.abs(doubled) / 2;
  return area(box) > 0 && real / area(box) > 0.8;
}
