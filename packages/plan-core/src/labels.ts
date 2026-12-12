import { add, convexContains, convexOverlap, type Point } from "./geometry.ts";

/** Nombre de un equipo, repartido en líneas para que quepa dentro de su rectángulo. */
export interface DrawingLabel {
  lines: string[];
  /** Alto de letra, mm. */
  size: number;
  /** Giro del texto en grados, como lo ve quien mira la pantalla (positivo: sentido del reloj). */
  angle: number;
  /** Centro del texto. */
  at: Point;
}

export interface LabelledBox {
  polygon: Point[];
  label: string;
  center: Point;
  rotation: number;
  w: number;
  d: number;
  /** Va colgado sobre otros equipos: se dibuja segmentado y cede el lugar a los de abajo. */
  overhead: boolean;
}

/** Ancho medio de una letra respecto de su alto, para la letra angosta del plano. */
const LETTER_RATIO = 0.5;
const LINE_RATIO = 1.15;
const OVERHEAD = [
  /^(campana|repisa)s?\b/i,
  /\b(aere[oa]|colgante)s?\b/i,
  // "Mural" a secas es un mueble colgado; un mesón o lavamanos mural va en el piso, contra el muro.
  /^mural(es)?\b|\b(mueble|gabinete|estante|repisa|despensa)s? mural(es)?\b/i,
  // El de jugos es un equipo de mesa; los demás son campanas.
  /^extractor(es)?\b(?!.*\b(jugo|citrico)s?\b)/i,
];

/** ¿Va colgado? Sale del nombre, que es lo que escribe el arquitecto. */
export function isOverhead(label: string): boolean {
  const plain = label.trim().normalize("NFD").replace(/\p{M}/gu, "");
  return OVERHEAD.some((pattern) => pattern.test(plain));
}

/** Pone nombre a todos los equipos sin que uno tape al otro, hasta donde el espacio lo permita. */
export function placeLabels(items: readonly LabelledBox[], textMm: number): DrawingLabel[] {
  const labels = new Map<LabelledBox, DrawingLabel>();
  const taken: Point[][] = [];
  const order = [...items].sort((p, q) => Number(p.overhead) - Number(q.overhead));
  for (const item of order) {
    const { label, upright } = fitLabel(item, textMm);
    const width = Math.max(...label.lines.map((line) => line.length)) * label.size * LETTER_RATIO;
    const height = label.lines.length * label.size * LINE_RATIO;
    const [bw, bd] = upright ? [height, width] : [width, height];
    let best: { at: Point; box: Point[]; cost: number } | undefined;
    for (const [x, y] of spots(item, bw, bd, label.size * 0.35)) {
      const at = place(item, x, y);
      const box = [
        place(item, x - bw / 2, y - bd / 2),
        place(item, x + bw / 2, y - bd / 2),
        place(item, x + bw / 2, y + bd / 2),
        place(item, x - bw / 2, y + bd / 2),
      ];
      const cost = costOf(item, box, items, taken);
      if (best === undefined || cost < best.cost) best = { at, box, cost };
      if (cost === 0) break;
    }
    if (best === undefined) continue;
    taken.push(best.box);
    labels.set(item, { ...label, at: best.at });
  }
  return items.map((item) => labels.get(item) as DrawingLabel);
}

/** Lugares posibles, de mejor a peor: el centro, los bordes y las esquinas. */
function spots(
  item: LabelledBox,
  width: number,
  depth: number,
  pad: number,
): Array<[number, number]> {
  const x = Math.max(0, (item.w - width) / 2 - pad);
  const y = Math.max(0, (item.d - depth) / 2 - pad);
  return [
    [0, 0],
    [0, y],
    [0, -y],
    [-x, 0],
    [x, 0],
    [-x, y],
    [x, y],
    [-x, -y],
    [x, -y],
  ];
}

function costOf(
  item: LabelledBox,
  box: readonly Point[],
  items: readonly LabelledBox[],
  taken: readonly Point[][],
): number {
  let cost = 0;
  for (const other of taken) if (convexOverlap(box, other)) cost += 5;
  for (const other of items) {
    if (other === item || !convexOverlap(box, other.polygon)) continue;
    const covered = convexContains(other.polygon, box);
    // Encima de un mesón es normal que el nombre quede sobre el mesón.
    const hosted = convexContains(other.polygon, item.polygon);
    if (covered && hosted) continue;
    cost += covered ? 2 : 3;
  }
  return cost;
}

/** Punto del rectángulo girado, medido desde su centro. */
function place(item: LabelledBox, x: number, y: number): Point {
  const theta = (item.rotation * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  return add(item.center, { x: x * cos - y * sin, y: x * sin + y * cos });
}

function fitLabel(
  item: LabelledBox,
  textMm: number,
): { label: Omit<DrawingLabel, "at">; upright: boolean } {
  const flat = wrap(item.label, item.w, item.d, textMm * 0.9);
  const turned = wrap(item.label, item.d, item.w, textMm * 0.9);
  const upright = turned.size > flat.size * 1.25;
  // Se lee desde abajo o desde la derecha, como en cualquier plano.
  let angle = (item.rotation + (upright ? -90 : 0)) % 180;
  if (angle > 90) angle -= 180;
  if (angle <= -90.001) angle += 180;
  return { label: { ...(upright ? turned : flat), angle }, upright };
}

/** Reparte el texto en una a tres líneas y elige la letra más grande que cabe. */
function wrap(
  label: string,
  width: number,
  height: number,
  maxSize: number,
): { lines: string[]; size: number } {
  const words = label.trim().split(/\s+/);
  let best = { lines: [label.trim()], size: 0 };
  for (let count = 1; count <= Math.min(3, words.length); count += 1) {
    const lines = splitWords(words, count);
    const longest = Math.max(...lines.map((line) => line.length), 1);
    const size = Math.min(
      maxSize,
      (width * 0.88) / (longest * LETTER_RATIO),
      (height * 0.86) / (lines.length * LINE_RATIO),
    );
    if (size > best.size * 1.05) best = { lines, size };
  }
  return best;
}

function splitWords(words: readonly string[], count: number): string[] {
  const target = words.join(" ").length / count;
  const lines: string[] = [];
  let line = "";
  words.forEach((word, index) => {
    const wordsLeft = words.length - index;
    const linesLeft = count - lines.length;
    const joined = line === "" ? word : `${line} ${word}`;
    if (line !== "" && linesLeft > 1 && (joined.length > target + 1 || wordsLeft < linesLeft)) {
      lines.push(line);
      line = word;
    } else {
      line = joined;
    }
  });
  return [...lines, line];
}
