import {
  add,
  convexContains,
  convexDistance,
  dist,
  dot,
  EPS,
  leftNormal,
  type Point,
  scale,
  sub,
  unit,
} from "./geometry.ts";

/**
 * Dónde va cada texto del plano. La pantalla, el PDF y el DXF usan esto mismo: ninguno vuelve a
 * decidir por su cuenta.
 *
 * Cada nombre prueba sus lugares en orden: adentro y derecho, adentro y girado si el equipo es alto,
 * con letra más chica (nunca bajo el mínimo), en más renglones y, al final, afuera con una línea
 * guía. Elige primero el que tiene menos lugares; después hay unas pocas vueltas de mejora. No hay
 * azar: el mismo plano da siempre lo mismo.
 */

/** Nombre de un equipo, repartido en renglones. */
export interface DrawingLabel {
  lines: string[];
  /** Alto de letra, mm. */
  size: number;
  /** Giro del texto en grados, como lo ve quien mira la pantalla (positivo: sentido del reloj). */
  angle: number;
  /** Centro del texto. */
  at: Point;
  /** Línea guía desde el equipo hasta el texto, si quedó afuera. */
  leader: [Point, Point] | null;
  /** Va pegado bajo el nombre de este otro equipo: es la campana de esa cocina. */
  joined_to?: string;
}

/** Texto de una cota. */
export interface DimText {
  /** Centro del texto. */
  at: Point;
  size: number;
  angle: number;
  /** Se corrió de su lugar normal, que es el medio de la línea de cota, para no pisar otra. */
  moved: boolean;
}

export interface LabelledItem {
  id: string;
  /** Rectángulo del equipo, girado o no. */
  polygon: readonly Point[];
  label: string;
  /** Va colgado sobre otros equipos: se dibuja segmentado y cede el lugar a los de abajo. */
  overhead: boolean;
}

interface DimLine {
  a: Point;
  b: Point;
  line_a: Point;
  line_b: Point;
  value: number;
  text?: DimText;
}

interface NoteText {
  at: Point;
  text: string;
  area_m2?: number;
}

/** Lo que hay dibujado y ningún nombre puede pisar. `Drawing` calza tal cual. */
export interface LabelScene {
  equipment: readonly LabelledItem[];
  walls: ReadonlyArray<{ polygon: readonly Point[]; joints: ReadonlyArray<readonly Point[]> }>;
  openings: ReadonlyArray<{
    gap: readonly Point[];
    lines: ReadonlyArray<readonly [Point, Point]>;
    arcs: ReadonlyArray<{ center: Point; from: Point; to: Point }>;
  }>;
  soffits: ReadonlyArray<{ polygon: readonly Point[] }>;
  dims: readonly DimLine[];
  notes: readonly NoteText[];
}

/** Altos de letra en mm del plano. */
export interface LabelSizes {
  /** El que se quiere para los nombres. */
  label: number;
  /** El más chico que todavía se lee. */
  min: number;
  /** El de los nombres de recinto (los dibuja un 15 % más grandes). */
  note: number;
  /** El de las cotas dibujadas al medio de su línea. Sin él se usa el `text` de cada cota. */
  dims?: number;
}

const LINE_RATIO = 1.15;
/** Ancho de cada letra respecto de su alto, en Barlow Semi Condensed, la letra del plano. */
const LETTER_WIDTHS: ReadonlyArray<readonly [number, string]> = [
  [0.14, "'"],
  [0.17, "|"],
  [0.2, " "],
  [0.22, "l·`"],
  [0.24, "iI.j,"],
  [0.29, '":;()'],
  [0.31, "!²³¡1"],
  [0.33, "ftº{}"],
  [0.36, "r-[]"],
  [0.41, "z×–/\\*°"],
  [0.45, "vx_sy?^¿7"],
  [0.475, "359ack+<=>268eZ"],
  [0.495, "ghnouFLbdpq$~"],
  [0.515, "04JSTEQY"],
  [0.545, "CPVXABGRDKO"],
  [0.59, "HUN"],
  [0.66, "&M#—w"],
  [0.77, "½mW"],
  [0.81, "%@"],
];
const WIDTH_OF = new Map(
  LETTER_WIDTHS.flatMap(([width, letters]) => [...letters].map((c) => [c, width] as const)),
);
/** Un signo que la letra no trae (un emoji) sale de otra: se supone tan ancho como alto. */
const UNKNOWN_WIDTH = 1.05;

/** Ancho de un texto, en altos de letra. */
export function textWidth(text: string): number {
  let width = 0;
  for (const letter of text.normalize("NFD").replace(/\p{M}/gu, "")) {
    width += WIDTH_OF.get(letter) ?? UNKNOWN_WIDTH;
  }
  return width;
}

/** Metros con coma, como se anotan en el croquis: 5,20. Con milímetros sueltos, tres decimales. */
function metres(mm: number): string {
  const digits = Math.abs(mm / 10 - Math.round(mm / 10)) < 0.05 ? 2 : 3;
  return (mm / 1000).toFixed(digits).replace(".", ",");
}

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

// ---------- Figuras ----------

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Polígono convexo con su caja, para descartar rápido lo que está lejos. */
interface Shape extends Box {
  points: readonly Point[];
  /** Es su propia caja: basta con comparar cajas. */
  straight: boolean;
  /** Hacia dónde mira cada lado, y de dónde a dónde llega la figura en esa dirección. */
  sides?: Float64Array;
}

function shapeOf(points: readonly Point[]): Shape {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of points) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  const edge = (value: number, low: number, high: number): boolean =>
    Math.abs(value - low) < 0.01 || Math.abs(value - high) < 0.01;
  const straight =
    points.length === 4 && points.every((p) => edge(p.x, x0, x1) && edge(p.y, y0, y1));
  return { points, x0, y0, x1, y1, straight };
}

function hits(p: Shape, q: Shape): boolean {
  if (p.x0 >= q.x1 || q.x0 >= p.x1 || p.y0 >= q.y1 || q.y0 >= p.y1) return false;
  if (p.straight && q.straight) return true;
  // Las cajas ya se cruzan: los lados de la inclinada son los que pueden separarlas.
  return p.straight ? !parted(q, p) && !parted(p, q) : !parted(p, q) && !parted(q, p);
}

/** Cuatro números por lado de la figura: dirección, mínimo y máximo. */
function sidesOf(shape: Shape): Float64Array {
  if (shape.sides) return shape.sides;
  const { points } = shape;
  const sides = new Float64Array(points.length * 4);
  points.forEach((from, index) => {
    const axis = leftNormal(unit(sub(points[(index + 1) % points.length] as Point, from)));
    const along = points.map((p) => dot(p, axis));
    sides.set([axis.x, axis.y, Math.min(...along), Math.max(...along)], index * 4);
  });
  shape.sides = sides;
  return sides;
}

/**
 * ¿Algún lado de `p` deja a `q` al otro lado? Es la cuenta de `convexOverlap`, sin crear nada en cada
 * vuelta: en un plano grande se hace millones de veces.
 */
function parted(p: Shape, q: Shape): boolean {
  const sides = sidesOf(p);
  for (let i = 0; i < sides.length; i += 4) {
    const x = sides[i] as number;
    const y = sides[i + 1] as number;
    let min = Infinity;
    let max = -Infinity;
    for (const point of q.points) {
      const value = point.x * x + point.y * y;
      if (value < min) min = value;
      if (value > max) max = value;
    }
    if (Math.min(sides[i + 3] as number, max) - Math.max(sides[i + 2] as number, min) <= EPS) {
      return true;
    }
  }
  return false;
}

/** Cuadros por lado. En un plano chico da lo mismo; en uno grande se mira una fracción. */
const CELLS = 24;

/** Cuántas figuras se han mirado. Es una cuenta y no un reloj: el mismo plano da siempre lo mismo. */
interface Effort {
  spent: number;
  /** Hasta dónde se busca. */
  most: number;
}

interface Entry<T> {
  item: T;
  /** En qué búsqueda se vio por última vez: así no sale repetida. */
  seen: number;
}

/** Las figuras repartidas en cuadros, para mirar solo lo que hay cerca y no el plano entero. */
class Nearby<T> {
  readonly #from: Point;
  readonly #side: number;
  readonly #cells = Array.from({ length: CELLS * CELLS }, (): Array<Entry<T>> => []);
  #search = 0;

  readonly #effort: Effort;

  constructor(area: Shape, effort: Effort) {
    this.#effort = effort;
    this.#from = { x: area.x0, y: area.y0 };
    this.#side = Math.max(1, area.x1 - area.x0, area.y1 - area.y0) / CELLS;
  }

  static of<T>(
    area: Shape,
    effort: Effort,
    items: readonly T[],
    shape: (item: T) => Shape,
  ): Nearby<T> {
    const nearby = new Nearby<T>(area, effort);
    for (const item of items) nearby.add(item, [shape(item)]);
    return nearby;
  }

  /** Lo que cae fuera del área queda en los cuadros del borde: nunca se pierde. */
  #cell(value: number, from: number): number {
    return Math.min(CELLS - 1, Math.max(0, Math.floor((value - from) / this.#side)));
  }

  #cellsOf(shape: Shape): Array<Array<Entry<T>>> {
    const found = [];
    const [x1, y1] = [this.#cell(shape.x1, this.#from.x), this.#cell(shape.y1, this.#from.y)];
    for (let y = this.#cell(shape.y0, this.#from.y); y <= y1; y += 1) {
      for (let x = this.#cell(shape.x0, this.#from.x); x <= x1; x += 1) {
        found.push(this.#cells[y * CELLS + x] as Array<Entry<T>>);
      }
    }
    return found;
  }

  add(item: T, shapes: readonly Shape[]): void {
    const entry = { item, seen: 0 };
    for (const cell of new Set(shapes.flatMap((shape) => this.#cellsOf(shape)))) cell.push(entry);
  }

  remove(item: T, shapes: readonly Shape[]): void {
    for (const cell of new Set(shapes.flatMap((shape) => this.#cellsOf(shape)))) {
      const at = cell.findIndex((entry) => entry.item === item);
      if (at >= 0) cell.splice(at, 1);
    }
  }

  /** Pasa por todo lo que podría tocar esa caja, y algo más. Se detiene si `visit` da true. */
  some(shape: Shape, visit: (item: T) => boolean): boolean {
    this.#search += 1;
    this.#effort.spent += 1;
    const x0 = this.#cell(shape.x0, this.#from.x);
    const x1 = this.#cell(shape.x1, this.#from.x);
    const y1 = this.#cell(shape.y1, this.#from.y);
    for (let y = this.#cell(shape.y0, this.#from.y); y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        for (const entry of this.#cells[y * CELLS + x] as Array<Entry<T>>) {
          if (entry.seen === this.#search) continue;
          entry.seen = this.#search;
          this.#effort.spent += 1;
          if (visit(entry.item)) return true;
        }
      }
    }
    return false;
  }
}

/** ¿Está `inner` completo dentro de `outer`? */
function holds(outer: Shape, inner: Shape, slack = 0.5): boolean {
  if (
    inner.x0 < outer.x0 - slack ||
    inner.y0 < outer.y0 - slack ||
    inner.x1 > outer.x1 + slack ||
    inner.y1 > outer.y1 + slack
  ) {
    return false;
  }
  return outer.straight || convexContains(outer.points, inner.points, slack);
}

function turn(p: Point, degrees: number): Point {
  if (degrees === 0) return p;
  const cos = Math.cos((degrees * Math.PI) / 180);
  const sin = Math.sin((degrees * Math.PI) / 180);
  return { x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos };
}

function box(at: Point, width: number, height: number, angle: number): Shape {
  const [w, h] = [width / 2, height / 2];
  if (angle === 0) {
    const [x0, y0, x1, y1] = [at.x - w, at.y - h, at.x + w, at.y + h];
    const points = [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ];
    return { points, x0, y0, x1, y1, straight: true };
  }
  const corners = [
    { x: -w, y: -h },
    { x: w, y: -h },
    { x: w, y: h },
    { x: -w, y: h },
  ];
  return shapeOf(corners.map((corner) => add(at, turn(corner, angle))));
}

/** Una línea como figura, con medio ancho `half`. */
function strip(a: Point, b: Point, half: number): Shape {
  const along = unit(sub(b, a));
  const n = scale(leftNormal(along.x === 0 && along.y === 0 ? { x: 1, y: 0 } : along), half);
  return shapeOf([add(a, n), add(b, n), sub(b, n), sub(a, n)]);
}

/** Barrido de una hoja de puerta. Con las cuerdas un poco afuera, para no quedar corto en el arco. */
function sector(arc: { center: Point; from: Point; to: Point }): Shape {
  const { center, from, to } = arc;
  const [u, v] = [sub(from, center), sub(to, center)];
  const middle = [15, 30, 45, 60, 75].map((degrees) => {
    const angle = (degrees * Math.PI) / 180;
    return add(center, add(scale(u, Math.cos(angle) * 1.01), scale(v, Math.sin(angle) * 1.01)));
  });
  return shapeOf([center, from, ...middle, to]);
}

/** Ángulo de lectura: desde abajo o desde la derecha, como en cualquier plano. */
function readable(degrees: number): number {
  let angle = degrees % 180;
  if (angle > 90.001) angle -= 180;
  if (angle <= -90.001) angle += 180;
  if (Math.abs(angle) < 0.01) return 0;
  return Math.abs(Math.abs(angle) - 90) < 0.01 ? -90 : angle;
}

// ---------- Cotas ----------

const DIM_GAP = 0.28;
const CAP = 0.72;

/** Una cota se lee sobre su línea. `raise`: a qué distancia, en altos de letra. */
function dimText(dim: DimLine, size: number, raise: number, along: number): DimText {
  const line = sub(dim.line_b, dim.line_a);
  const angle = readable((Math.atan2(line.y, line.x) * 180) / Math.PI);
  const middle = scale(add(dim.line_a, dim.line_b), 0.5);
  const at = add(middle, turn({ x: along, y: -size * (raise + CAP / 2) }, angle));
  return { at, size, angle, moved: raise !== DIM_GAP || along !== 0 };
}

const dimShape = (dim: DimLine, text: DimText): Shape =>
  box(text.at, textWidth(metres(dim.value)) * text.size, text.size * (CAP + 0.2), text.angle);

/** Texto de cada cota sin bajar del mínimo: donde el tramo es corto, sube o se corre. */
export function placeDims(dims: readonly DimLine[], size: number, min: number): DimText[] {
  const placed = new Map<DimLine, DimText>();
  const taken: Shape[] = [];
  const short: DimLine[] = [];
  const put = (dim: DimLine, text: DimText): void => {
    placed.set(dim, text);
    taken.push(dimShape(dim, text));
  };
  for (const dim of dims) {
    const room = dist(dim.line_a, dim.line_b) * 0.92;
    const fits = Math.min(size, room / textWidth(metres(dim.value)));
    if (fits >= min) put(dim, dimText(dim, fits, DIM_GAP, 0));
    else short.push(dim);
  }
  for (const dim of short) {
    const side = textWidth(metres(dim.value)) * min * 0.6;
    const spots = [0.4, 1.3].flatMap((raise) =>
      [0, side, -side, side * 2, -side * 2].map((along) => dimText(dim, min, raise, along)),
    );
    const free = spots.find((text) => {
      const shape = dimShape(dim, text);
      return taken.every((other) => !hits(shape, other));
    });
    put(dim, free ?? (spots[0] as DimText));
  }
  return dims.map((dim) => placed.get(dim) as DimText);
}

/** Como dibuja la pantalla las cotas: al medio, y más chicas si el tramo es corto. */
function centredDim(dim: DimLine, size: number): DimText {
  const length = dist(dim.line_a, dim.line_b);
  const shown = metres(dim.value);
  const own = Math.max(size * 0.62, Math.min(size, (length * 0.92) / (shown.length * 0.5)));
  return dimText(dim, own, DIM_GAP, 0);
}

// ---------- Nombres de recinto ----------

function noteShape(note: NoteText, size: number, at: Point = note.at): Shape {
  const area = note.area_m2 === undefined ? "" : `${note.area_m2.toFixed(1)} m²`;
  const width = Math.max(textWidth(note.text) * 1.15, textWidth(area)) * size;
  const [up, down] = [size * 0.95, size * (area === "" ? 0.3 : 1.4)];
  return box({ x: at.x, y: at.y + (down - up) / 2 }, width, up + down, 0);
}

/**
 * Lugar donde se escribe el nombre de un recinto: el suyo o, si un equipo le cae encima, el libre
 * más cercano dentro del recinto. Las notas que no nombran un recinto no se mueven.
 */
export function placeNote(
  note: NoteText,
  room: readonly Point[],
  scene: Omit<LabelScene, "notes">,
  size: number,
): Point {
  const outer = shapeOf(room);
  const busy = [
    ...scene.equipment.map((item) => shapeOf(item.polygon)),
    ...fixedShapes({ ...scene, notes: [] }, { label: size, min: size, note: size }),
  ];
  const free = (at: Point): boolean => {
    const shape = noteShape(note, size * 1.3, at);
    return (
      shape.x0 >= outer.x0 &&
      shape.x1 <= outer.x1 &&
      shape.y0 >= outer.y0 &&
      shape.y1 <= outer.y1 &&
      busy.every((other) => !hits(shape, other))
    );
  };
  if (free(note.at)) return note.at;
  const step = Math.max(size, (outer.x1 - outer.x0) / 40, (outer.y1 - outer.y0) / 40);
  let best: { at: Point; away: number } | undefined;
  for (let x = outer.x0; x <= outer.x1; x += step) {
    for (let y = outer.y0; y <= outer.y1; y += step) {
      const away = dist({ x, y }, note.at);
      if (best !== undefined && away >= best.away) continue;
      if (isInside({ x, y }, room) && free({ x, y })) best = { at: { x, y }, away };
    }
  }
  return best?.at ?? note.at;
}

export function isInside(p: Point, polygon: readonly Point[]): boolean {
  let result = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i] as Point;
    const b = polygon[j] as Point;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      result = !result;
    }
  }
  return result;
}

// ---------- Nombres de los equipos ----------

/** Un choque pesa más que cualquier suma de preferencias. */
const CLASH = 1000;
/** Lo menos que cuesta sacar un nombre afuera: más que cualquier lugar limpio adentro. */
const OUTSIDE = 6;
const MAX_LINES = 3;
const ROUNDS = 3;

/** Lugares de menor a mayor `base`. El lugar completo se arma solo si se llega a mirar. */
interface Spots {
  bases: ArrayLike<number>;
  at: (index: number) => Spot;
}

/** Uno o dos equipos que comparten nombre: la cocina y su campana. */
interface Unit {
  members: LabelledItem[];
  shapes: Shape[];
}

interface Spot {
  lines: string[][];
  size: number;
  angle: number;
  at: Point;
  shape: Shape;
  leader: [Point, Point] | null;
  /** La línea guía como figura. Aparece junto con `cost`. */
  leaderShape: Shape | null;
  /** Preferencia por el lugar, sin mirar qué hay debajo: nunca es más que `cost`. */
  base: number;
  /** Preferencia más choques con lo que no se mueve. Se calcula solo si el lugar entra en carrera. */
  cost?: number;
  /** Lo que se sabe que cuesta por lo menos, si se dejó de contar antes de terminar. */
  least?: number;
}

interface World {
  equipment: Array<{ item: LabelledItem; shape: Shape }>;
  limits: Shape;
  effort: Effort;
  sizes: LabelSizes;
  /** Lo que no se mueve, para buscar solo alrededor. */
  near: {
    fixed: Nearby<Shape>;
    /** Los textos: una línea guía tampoco los cruza. */
    texts: Nearby<Shape>;
    walls: Nearby<Shape>;
    equipment: Nearby<World["equipment"][number]>;
  };
}

/** Todo lo quieto que no es un equipo. */
function fixedShapes(scene: LabelScene, sizes: LabelSizes): Shape[] {
  const thin = sizes.min * 0.08;
  return [
    ...scene.walls.flatMap((wall) => [wall.polygon, ...wall.joints].map(shapeOf)),
    ...scene.openings.flatMap((item) => [
      shapeOf(item.gap),
      ...item.arcs.map(sector),
      ...item.lines.map(([a, b]) => strip(a, b, thin)),
    ]),
    ...scene.soffits.flatMap(({ polygon }) =>
      polygon.map((a, index) => strip(a, polygon[(index + 1) % polygon.length] as Point, thin)),
    ),
    ...scene.dims.flatMap((dim) => [
      strip(dim.line_a, dim.line_b, thin),
      strip(dim.a, dim.line_a, thin),
      strip(dim.b, dim.line_b, thin),
    ]),
    ...textShapes(scene, sizes),
  ];
}

function textShapes(scene: LabelScene, sizes: LabelSizes): Shape[] {
  return [
    ...scene.dims.map((dim) => {
      const drawn = sizes.dims === undefined ? dim.text : centredDim(dim, sizes.dims);
      return dimShape(dim, drawn ?? centredDim(dim, sizes.note));
    }),
    ...scene.notes.map((note) => noteShape(note, sizes.note)),
  ];
}

/** Un nombre para cada equipo, en el mismo orden, sin que ninguno pise a otro ni a nada dibujado. */
export function placeLabels(
  scene: LabelScene,
  sizes: LabelSizes,
  most = SCREEN_EFFORT,
): DrawingLabel[] {
  const equipment = scene.equipment.map((item) => ({ item, shape: shapeOf(item.polygon) }));
  const fixed = fixedShapes(scene, sizes);
  const same = (shape: Shape): Shape => shape;
  const limits = hull([...fixed, ...equipment.map((entry) => entry.shape)]);
  const effort: Effort = { spent: 0, most };
  const world: World = {
    equipment,
    near: {
      fixed: Nearby.of(limits, effort, fixed, same),
      texts: Nearby.of(limits, effort, textShapes(scene, sizes), same),
      walls: Nearby.of(
        limits,
        effort,
        scene.walls.map((wall) => shapeOf(wall.polygon)),
        same,
      ),
      equipment: Nearby.of(limits, effort, equipment, (entry) => entry.shape),
    },
    limits,
    effort,
    sizes,
  };
  const units = unitsOf(equipment.filter(({ item }) => item.label.trim() !== ""));
  const chosen = settle(units, world);
  const labels = new Map<LabelledItem, DrawingLabel>();
  for (const [unit, spot] of chosen) {
    for (const [item, label] of labelsOf(unit, spot)) labels.set(item, label);
  }
  return equipment.map(
    ({ item, shape }) =>
      labels.get(item) ?? {
        lines: [],
        size: sizes.label,
        angle: 0,
        at: centreOf(shape),
        leader: null,
      },
  );
}

const centreOf = (shape: Box): Point => ({
  x: (shape.x0 + shape.x1) / 2,
  y: (shape.y0 + shape.y1) / 2,
});

function hull(shapes: readonly Shape[]): Shape {
  if (shapes.length === 0) return shapeOf([{ x: 0, y: 0 }]);
  return shapeOf(
    shapes.flatMap((shape) => [
      { x: shape.x0, y: shape.y0 },
      { x: shape.x1, y: shape.y1 },
    ]),
  );
}

/**
 * Junta cada campana con lo que tiene debajo si es una sola cosa. Si cubre varias, su nombre va
 * aparte: pegado a una de ellas diría algo falso. Dos equipos en el mismo sitio (un horno bajo su
 * anafe) también comparten nombre.
 */
function unitsOf(equipment: World["equipment"]): Unit[] {
  type Entry = World["equipment"][number];
  const over = (top: Entry, under: Entry): boolean => {
    const { x0, y0, x1, y1 } = under.shape;
    return holds(top.shape, under.shape, Math.min(x1 - x0, y1 - y0) * 0.15);
  };
  const joined = new Map<Entry, Entry>();
  const hosts = new Set<Entry>();
  for (const [index, top] of equipment.entries()) {
    const under = equipment.filter(
      (other, at) =>
        other !== top &&
        !other.item.overhead &&
        over(top, other) &&
        (top.item.overhead || (over(other, top) && at < index)),
    );
    const [only] = under;
    if (only === undefined || under.length > 1 || hosts.has(only) || joined.has(only)) continue;
    // También cubre buena parte de un vecino: no es solo de `only`.
    const shared = equipment.some(
      (other) =>
        other !== top &&
        other !== only &&
        !other.item.overhead &&
        !holds(other.shape, only.shape, 1) &&
        common(top.shape, other.shape) > area(top.shape) * 0.15,
    );
    if (shared) continue;
    joined.set(top, only);
    hosts.add(only);
  }
  return equipment
    .filter((entry) => !joined.has(entry))
    .map((entry) => {
      const guests = equipment.filter((other) => joined.get(other) === entry);
      const all = [entry, ...guests];
      return { members: all.map((e) => e.item), shapes: all.map((e) => e.shape) };
    });
}

const area = (shape: Shape): number => (shape.x1 - shape.x0) * (shape.y1 - shape.y0);

/** Superficie que comparten las cajas de dos figuras. */
function common(p: Shape, q: Shape): number {
  const width = Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0);
  const height = Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0);
  return Math.max(0, width) * Math.max(0, height);
}

function labelsOf(unit: Unit, spot: Spot): Array<[LabelledItem, DrawingLabel]> {
  const total = spot.lines.reduce((sum, lines) => sum + lines.length, 0);
  const host = unit.members[0] as LabelledItem;
  let before = 0;
  return unit.members.map((item, index) => {
    const lines = spot.lines[index] as string[];
    const down = (before + lines.length / 2 - total / 2) * LINE_RATIO * spot.size;
    before += lines.length;
    const at = add(spot.at, turn({ x: 0, y: down }, spot.angle));
    const label = { lines, size: spot.size, angle: spot.angle, at };
    return [
      item,
      index === 0
        ? { ...label, leader: spot.leader }
        : { ...label, leader: null, joined_to: host.id },
    ];
  });
}

/** Las esquinas de lo que ocupa un nombre, con su línea guía. */
export function textBounds(label: DrawingLabel): Point[] {
  if (label.lines.length === 0) return [];
  const { width, height } = measure([label.lines], label.size);
  return [...box(label.at, width, height, label.angle).points, ...(label.leader ?? [])];
}

// ---------- Lugares posibles ----------

/** Repartos del nombre en renglones, uno por cada cantidad, para todos los que comparten sitio. */
function layouts(unit: Unit): string[][][] {
  return unit.members.reduce<string[][][]>(
    (partial, item) => {
      const options = wraps(item.label);
      return partial.flatMap((done) => options.map((lines) => [...done, lines]));
    },
    [[]],
  );
}

function measure(lines: readonly string[][], size: number): { width: number; height: number } {
  const all = lines.flat();
  return {
    width: Math.max(...all.map(textWidth)) * size,
    height: all.length * LINE_RATIO * size,
  };
}

/** Renglones de más: menos es mejor. */
const extraLines = (lines: readonly string[][]): number =>
  lines.reduce((sum, own) => sum + own.length - 1, 0);

function insideSpots(unit: Unit, world: World): Spot[] {
  const own = unit.shapes[0] as Shape;
  const { label, min } = world.sizes;
  const steps = label > min * 1.02 ? [label, (label + min) / 2, min] : [Math.max(label, min)];
  const spots: Spot[] = [];
  const center = middleOf(own.points);
  const rivals = world.equipment
    .filter(({ item, shape }) => !unit.members.includes(item) && hits(shape, own))
    .map(({ shape }) => shape.points.map((p) => sub(p, center)));
  const angles = anglesOf(own);
  for (const lines of layouts(unit)) {
    const text = measure(lines, 1);
    for (const angle of angles) {
      // Medidas del equipo a lo largo y a lo ancho del texto.
      const [across, down] = [turn({ x: 1, y: 0 }, angle), turn({ x: 0, y: 1 }, angle)];
      const [room, depth] = [extent(own.points, across), extent(own.points, down)];
      const flat = room >= depth * 0.6;
      for (const [step, size] of steps.entries()) {
        const width = (text.width + 0.36) * size;
        const height = (text.height + 0.1) * size;
        if (width > room || height > depth) continue;
        const [dx, dy] = [(room - width) / 2, (depth - height) / 2];
        const xs = stops(dx, width, size, rivals, across);
        const ys = stops(dy, height, size, rivals, down);
        for (const x of xs) {
          for (const y of ys) {
            const at = add(center, add(scale(across, x), scale(down, y)));
            const shape = box(at, width, height, angle);
            if (!unit.shapes.every((outer) => holds(outer, shape))) continue;
            const base =
              (angle === 0 ? 0 : flat ? 2.5 : 0.6) +
              step * 0.45 +
              extraLines(lines) +
              Math.min(1, (Math.hypot(x, y) / size) * 0.02);
            // La cola de la "p" baja más de lo que sube la mayúscula: donde queda justo, se compensa.
            const drawn = dy < size * 0.3 ? sub(at, scale(down, size * 0.08)) : at;
            spots.push({
              lines,
              size,
              angle,
              at: drawn,
              shape,
              leader: null,
              leaderShape: null,
              base,
            });
          }
        }
      }
    }
  }
  return spots;
}

/** Al medio de su equipo, aunque se salga: con la letra más chica y el reparto que más se acerca. */
function onTop(unit: Unit, world: World): Spot {
  const own = unit.shapes[0] as Shape;
  const size = world.sizes.min;
  const at = middleOf(own.points);
  const options = layouts(unit).flatMap((lines) => {
    const { width, height } = measure(lines, size);
    return anglesOf(own).map((angle) => {
      const room = extent(own.points, turn({ x: 1, y: 0 }, angle));
      const depth = extent(own.points, turn({ x: 0, y: 1 }, angle));
      return { lines, angle, width, height, over: Math.max(width / room, height / depth) };
    });
  });
  const best = options.reduce((p, q) => (q.over < p.over - 1e-6 ? q : p));
  const { lines, angle, width, height } = best;
  const shape = box(at, width, height, angle);
  return { lines, size, angle, at, shape, leader: null, leaderShape: null, base: CLASH };
}

/** Los giros que se prueban adentro: derecho y a lo largo del equipo. */
function anglesOf(own: Shape): number[] {
  const edge = directionOf(own.points);
  const tilt = readable((Math.atan2(edge.y, edge.x) * 180) / Math.PI);
  return tilt === 0 || tilt === -90 ? [0, -90] : [0, tilt, readable(tilt + 90)];
}

/** Puntos donde probar a lo largo de un eje: el centro, una grilla y justo al lado de cada estorbo. */
function stops(
  reach: number,
  length: number,
  size: number,
  rivals: ReadonlyArray<readonly Point[]>,
  axis: Point,
): number[] {
  const found = new Set([0]);
  const count = Math.min(10, Math.ceil(reach / size));
  for (let i = 1; i <= count; i += 1) {
    found.add((reach * i) / count);
    found.add((-reach * i) / count);
  }
  for (const points of rivals) {
    const along = points.map((p) => dot(p, axis));
    for (const gap of [0.05, 0.5]) {
      found.add(Math.max(...along) + length / 2 + size * gap);
      found.add(Math.min(...along) - length / 2 - size * gap);
    }
  }
  return [...found].filter((value) => Math.abs(value) <= reach + 0.01);
}

const RINGS = [0.6, 1.1, 1.8, 2.8, 4, 6, 9];

function outsideSpots(unit: Unit, world: World): Spots {
  const own = unit.shapes[0] as Shape;
  const all = hull(unit.shapes);
  const { label, min } = world.sizes;
  const sizes = label > min * 1.02 ? [label, min] : [Math.max(label, min)];
  const spots: OutsideSpot[] = [];
  for (const lines of outsideLayouts(unit)) {
    for (const [step, size] of sizes.entries()) {
      const text = measure(lines, size);
      const { width, height } = text;
      for (const ring of RINGS) {
        const gap = ring * size;
        const [mx, my] = [(all.x0 + all.x1) / 2, (all.y0 + all.y1) / 2];
        const [sx, sy] = [(all.x1 - all.x0 + width) / 2, (all.y1 - all.y0 + height) / 2];
        for (const slide of [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2]) {
          const [x, y] = [mx + slide * sx, my + slide * sy];
          for (const at of [
            { x, y: all.y1 + gap + height / 2 },
            { x, y: all.y0 - gap - height / 2 },
            { x: all.x0 - gap - width / 2, y },
            { x: all.x1 + gap + width / 2, y },
          ]) {
            spots.push({ lines, size, text, at, taste: step * 0.45 });
          }
        }
      }
    }
  }
  return rankedOutside(unit, own, spots, world);
}

/** Afuera hay espacio: basta con probar en un renglón o en dos. */
function outsideLayouts(unit: Unit): string[][][] {
  const options = unit.members.map((item) => wraps(item.label));
  const pick = (count: number): string[][] =>
    options.map((own) => own[Math.min(count, own.length) - 1] as string[]);
  const [one, two] = [pick(1), pick(2)];
  return extraLines(two) > 0 ? [one, two] : [one];
}

interface OutsideSpot {
  lines: string[][];
  size: number;
  text: { width: number; height: number };
  at: Point;
  taste: number;
}

/** Los pone en orden con la pura preferencia. En un plano grande son cientos de miles. */
function rankedOutside(unit: Unit, own: Shape, spots: readonly OutsideSpot[], world: World): Spots {
  const overhead = unit.members[0]?.overhead === true;
  const { limits } = world;
  const all = Float64Array.from(spots, ({ lines, size, text, at, taste }) => {
    const [w, h] = [(text.width + size * 0.3) / 2, (text.height + size * 0.1) / 2];
    const [x0, y0, x1, y1] = [at.x - w, at.y - h, at.x + w, at.y + h];
    const leader = leaderOf(own, overhead, { x0, y0, x1, y1 }, size);
    const beyond =
      Math.max(0, limits.x0 - x0, x1 - limits.x1) + Math.max(0, limits.y0 - y0, y1 - limits.y1);
    return (
      OUTSIDE +
      taste +
      extraLines(lines) * 0.5 +
      dist(leader[0], leader[1]) / size +
      (beyond > 0 ? 4 + beyond / size : 0)
    );
  });
  const order = spots
    .map((_, index) => index)
    .sort((p, q) => (all[p] as number) - (all[q] as number));
  const made: Spot[] = [];
  return {
    bases: Float64Array.from(order, (index) => all[index] as number),
    at: (place) => {
      const known = made[place];
      if (known) return known;
      const index = order[place] as number;
      const { lines, size, text, at } = spots[index] as OutsideSpot;
      const shape = box(at, text.width + size * 0.3, text.height + size * 0.1, 0);
      const leader = leaderOf(own, overhead, shape, size);
      const base = all[index] as number;
      const spot = { lines, size, angle: 0, at, shape, leader, leaderShape: null, base };
      made[place] = spot;
      return spot;
    },
  };
}

/**
 * Lo que cuesta un lugar por lo que ya está dibujado ahí. Si los choques ya lo dejan en `limit` o más,
 * no sigue contando: devuelve lo que lleva, que alcanza para descartarlo.
 */
function costOf(unit: Unit, spot: Spot, world: World, limit = Infinity): number {
  if (spot.cost !== undefined) return spot.cost;
  if (spot.least !== undefined && spot.least >= limit) return spot.least;
  const { shape, leader, size, base } = spot;
  // Cuántos choques bastan para descartarlo.
  const enough = Math.ceil((limit - base) / CLASH);
  let clashes = staticClashes(unit, shape, world, leader === null, enough);
  let cost = base;
  if (leader !== null && clashes < enough) {
    const leaderShape = (spot.leaderShape ??= strip(leader[0], leader[1], size * 0.05));
    world.near.texts.some(leaderShape, (text) => {
      if (hits(leaderShape, text)) clashes += 1;
      return clashes >= enough;
    });
    if (clashes < enough) {
      if (world.near.walls.some(leaderShape, (wall) => hits(leaderShape, wall))) cost += 14;
      world.near.equipment.some(leaderShape, ({ item, shape: other }) => {
        if (!unit.members.includes(item) && hits(leaderShape, other)) {
          cost += holds(other, unit.shapes[0] as Shape, 1) ? 0 : 2;
        }
        return false;
      });
    }
  }
  if (clashes >= enough) {
    spot.least = base + clashes * CLASH;
    return spot.least;
  }
  spot.cost = clashes * CLASH + cost + (clashes > 0 ? 0 : crowding(unit, shape, world, size));
  return spot.cost;
}

/** Del equipo al texto por el camino más corto. Parte un poco adentro, para que se vea de quién es. */
function leaderOf(own: Shape, overhead: boolean, text: Box, size: number): [Point, Point] {
  const goal = centreOf(text);
  const { points } = own;
  let from = points[0] as Point;
  points.forEach((a, index) => {
    const b = points[(index + 1) % points.length] as Point;
    const ab = sub(b, a);
    const t = dot(sub(goal, a), ab) / Math.max(dot(ab, ab), 1e-9);
    const near = add(a, scale(ab, Math.min(1, Math.max(0, t))));
    if (dist(near, goal) < dist(from, goal) - 1e-6) from = near;
  });
  if (!overhead) {
    // Derecho hacia adentro, siguiendo la misma línea, y nunca más allá de la mitad del equipo.
    const depth = Math.min(own.x1 - own.x0, own.y1 - own.y0) / 2;
    from = add(from, scale(unit(sub(from, goal)), Math.min(size * 0.45, depth)));
  }
  const clamp = (value: number, low: number, high: number): number =>
    Math.min(high, Math.max(low, value));
  const to = { x: clamp(from.x, text.x0, text.x1), y: clamp(from.y, text.y0, text.y1) };
  return [from, to];
}

/**
 * Cosas quietas que pisa un texto: muros, vanos, cotas, notas y bordes de otros equipos. Al llegar a
 * `enough` ya no cuenta más.
 */
function staticClashes(
  unit: Unit,
  shape: Shape,
  world: World,
  inside: boolean,
  enough: number,
): number {
  let clashes = 0;
  world.near.fixed.some(shape, (other) => {
    if (hits(shape, other)) clashes += 1;
    return clashes >= enough;
  });
  if (clashes >= enough) return clashes;
  const own = unit.shapes[0] as Shape;
  world.near.equipment.some(shape, ({ item, shape: other }) => {
    if (!hits(shape, other)) return false;
    if (unit.members.includes(item)) {
      if (!inside) clashes += 1;
    } else {
      // Entero dentro de otro equipo solo se entiende si ese otro lo sostiene o cuelga encima.
      const covered = holds(other, shape, 0);
      if (!covered || !(item.overhead || holds(other, own, 1))) clashes += 1;
    }
    return clashes >= enough;
  });
  return clashes;
}

/** Cuánto molesta lo que queda cerca, y lo que cuelga encima. */
function crowding(unit: Unit, shape: Shape, world: World, size: number): number {
  let near = Infinity;
  let cost = 0;
  const reach = size * 1.2;
  const around = shapeOf([
    { x: shape.x0 - reach, y: shape.y0 - reach },
    { x: shape.x1 + reach, y: shape.y0 - reach },
    { x: shape.x1 + reach, y: shape.y1 + reach },
    { x: shape.x0 - reach, y: shape.y1 + reach },
  ]);
  const own = unit.shapes[0] as Shape;
  world.near.equipment.some(around, ({ item, shape: other }) => {
    if (unit.members.includes(item) || !hits(around, other)) return false;
    if (hits(shape, other)) {
      if (item.overhead) cost += 1.5;
      return false;
    }
    // Los vecinos importan si están encima de este equipo o si el nombre va afuera.
    if (hits(other, own) || !hits(shape, own)) near = Math.min(near, gapOf(shape, other));
    return false;
  });
  return cost + (near < reach ? (1 - near / reach) * 0.8 : 0);
}

function gapOf(p: Shape, q: Shape): number {
  if (!p.straight || !q.straight) return convexDistance(p.points, q.points);
  return Math.hypot(Math.max(0, p.x0 - q.x1, q.x0 - p.x1), Math.max(0, p.y0 - q.y1, q.y0 - p.y1));
}

// ---------- Elección ----------

/** Desde aquí un equipo tiene lugar de sobra y da lo mismo cuánto. */
const PLENTY = 12;

/**
 * Cuánto se busca, contado en figuras miradas: cerca de medio segundo. Una cocina normal usa menos de
 * la décima parte. En un plano de cientos de equipos con la letra grande no hay lugar para todos, y
 * buscarlo tomaba más de medio minuto: ahí los que faltan quedan sobre su equipo, y al acercar la
 * vista vuelven a caber.
 */
const SCREEN_EFFORT = 1_500_000;
/** Para el papel: ahí nadie se puede acercar, y vale la pena esperar unos segundos. */
export const PAPER_EFFORT = 15_000_000;

/** Elige un lugar para cada nombre. Los que tienen menos donde ponerse eligen primero. */
function settle(units: readonly Unit[], world: World): Map<Unit, Spot> {
  const chosen = new Map<Unit, Spot>();
  // Los nombres ya puestos, para comparar cada lugar solo con los que tiene cerca.
  const taken = new Nearby<Spot>(world.limits, world.effort);
  const drawn = (spot: Spot): Shape[] =>
    spot.leaderShape === null ? [spot.shape] : [spot.shape, spot.leaderShape];
  const inside = new Map(
    units.map((unit) => {
      const spots = insideSpots(unit, world).sort((p, q) => p.base - q.base);
      return [unit, spots] as const;
    }),
  );
  // Los de afuera se buscan solo si adentro no quedó un buen lugar, y una sola vez.
  const once = (search: (unit: Unit, world: World) => Spots): ((unit: Unit) => Spots) => {
    const known = new Map<Unit, Spots>();
    return (unit) => {
      const spots = known.get(unit) ?? search(unit, world);
      known.set(unit, spots);
      return spots;
    };
  };
  const outsideOf = once(outsideSpots);
  const farOf = once(farSpots);
  const freedom = (unit: Unit): number => {
    let count = 0;
    for (const spot of inside.get(unit) ?? []) {
      if (costOf(unit, spot, world) < CLASH) count += 1;
      if (count === PLENTY) break;
    }
    return count === 0 ? Infinity : count;
  };
  const order = units
    .map((unit, index) => ({ unit, index, room: freedom(unit) }))
    .sort((p, q) => (p.room === q.room ? p.index - q.index : p.room - q.room))
    .map(({ unit }) => unit);
  const tired = (): boolean => world.effort.spent > world.effort.most;
  const choose = (unit: Unit): Choice | undefined => {
    const own = chosen.get(unit);
    if (tired()) {
      const spots = listed(inside.get(unit) ?? []);
      return (
        search(unit, spots, taken, own, world, CLASH) ?? { spot: onTop(unit, world), cost: CLASH }
      );
    }
    let best = cheapest(unit, listed(inside.get(unit) ?? []), taken, own, world);
    if (best === undefined || best.cost > OUTSIDE) {
      best = cheapest(unit, outsideOf(unit), taken, own, world, best);
    }
    // Lo que todavía choca busca en todo el plano, y si hace falta más allá de sus cotas.
    if (best === undefined || best.cost >= CLASH) {
      best = cheapest(unit, farOf(unit), taken, own, world, best);
    }
    return best;
  };

  for (let round = 0; round <= ROUNDS; round += 1) {
    let changed = false;
    for (const unit of order) {
      // Las vueltas de mejora se dejan hasta donde alcanzó: todos tienen ya su lugar.
      if (round > 0 && tired()) return chosen;
      const best = choose(unit);
      if (best === undefined || best.spot === chosen.get(unit)) continue;
      const before = chosen.get(unit);
      if (before) taken.remove(before, drawn(before));
      taken.add(best.spot, drawn(best.spot));
      chosen.set(unit, best.spot);
      changed = true;
    }
    if (!changed) break;
  }
  return chosen;
}

const listed = (spots: readonly Spot[]): Spots => ({
  bases: spots.map((spot) => spot.base),
  at: (index) => spots[index] as Spot,
});

interface Choice {
  spot: Spot;
  cost: number;
}

/**
 * El mejor lugar dado lo que ya eligieron los demás. `spots` viene de menor a mayor `base`. `own`: el
 * que tiene puesto ahora, que no se estorba a sí mismo.
 */
function cheapest(
  unit: Unit,
  spots: Spots,
  taken: Nearby<Spot>,
  own: Spot | undefined,
  world: World,
  start?: Choice,
): Choice | undefined {
  // Primero solo los limpios: el primer choque descarta el lugar. Si hay uno, gana seguro, porque un
  // choque cuesta más que todo lo demás. Contarlos todos hace falta solo si no quedó ninguno.
  if (start === undefined || start.cost >= CLASH) {
    const clean = search(unit, spots, taken, own, world, CLASH);
    if (clean) return clean;
  }
  return search(unit, spots, taken, own, world, start?.cost ?? Infinity) ?? start;
}

/** El primero de los más baratos bajo `most`, si hay. */
function search(
  unit: Unit,
  spots: Spots,
  taken: Nearby<Spot>,
  own: Spot | undefined,
  world: World,
  most: number,
): Choice | undefined {
  let best: Choice | undefined;
  for (let index = 0; index < spots.bases.length; index += 1) {
    const limit = best?.cost ?? most;
    if ((spots.bases[index] as number) >= limit) break;
    const spot = spots.at(index);
    // Con lo que ya se sabe que pierde no se sigue: en un plano grande es casi todo el trabajo.
    const alone = costOf(unit, spot, world, limit);
    if (alone >= limit) continue;
    const cost = alone + costAmong(spot, taken, own, limit - alone);
    if (cost < limit) best = { spot, cost };
  }
  return best;
}

/** Choques con los nombres y las líneas guía ya puestos. Al llegar a `limit` ya no cuenta más. */
function costAmong(
  { shape, leaderShape }: Spot,
  taken: Nearby<Spot>,
  own: Spot | undefined,
  limit: number,
): number {
  let cost = 0;
  taken.some(shape, (other) => {
    if (other === own) return false;
    if (hits(shape, other.shape)) cost += CLASH;
    if (other.leaderShape !== null && hits(shape, other.leaderShape)) cost += CLASH;
    return cost >= limit;
  });
  if (leaderShape === null || cost >= limit) return cost;
  taken.some(leaderShape, (other) => {
    if (other === own) return false;
    if (hits(leaderShape, other.shape)) cost += CLASH;
    if (other.leaderShape !== null && hits(leaderShape, other.leaderShape)) cost += 8;
    return cost >= limit;
  });
  return cost;
}

/** Una grilla sobre todo el plano y un poco más: afuera de las cotas siempre hay lugar. */
function farSpots(unit: Unit, world: World): Spots {
  const own = unit.shapes[0] as Shape;
  const size = world.sizes.min;
  const { limits } = world;
  const spots: OutsideSpot[] = [];
  for (const lines of outsideLayouts(unit)) {
    const text = measure(lines, size);
    const { width, height } = text;
    const [mx, my] = [width / 2 + size * 6, height / 2 + size * 6];
    const stepX = Math.max(size, (limits.x1 - limits.x0 + 2 * mx) / 32);
    const stepY = Math.max(size, (limits.y1 - limits.y0 + 2 * my) / 32);
    for (let x = limits.x0 - mx; x <= limits.x1 + mx; x += stepX) {
      for (let y = limits.y0 - my; y <= limits.y1 + my; y += stepY) {
        spots.push({ lines, size, text, at: { x, y }, taste: 0.45 });
      }
    }
  }
  return rankedOutside(unit, own, spots, world);
}

const middleOf = (points: readonly Point[]): Point =>
  scale(
    points.reduce((sum, p) => add(sum, p), { x: 0, y: 0 }),
    1 / Math.max(points.length, 1),
  );

const directionOf = (points: readonly Point[]): Point =>
  unit(sub(points[1] ?? { x: 1, y: 0 }, points[0] ?? { x: 0, y: 0 }));

function extent(points: readonly Point[], axis: Point): number {
  const along = points.map((p) => dot(p, axis));
  return Math.max(...along) - Math.min(...along);
}

// ---------- Renglones ----------

/** El nombre en uno, dos o tres renglones: de cada cantidad, el reparto más parejo. */
function wraps(label: string): string[][] {
  const words = label.trim().split(/\s+/);
  const options = [[words.join(" ")]];
  for (let count = 2; count <= Math.min(MAX_LINES, words.length); count += 1) {
    const best = splits(words, count)
      .map((lines) => ({ lines, cost: raggedness(lines) }))
      .reduce((p, q) => (q.cost < p.cost ? q : p));
    // Un "4" solo en su renglón se lee como otra cosa: es mejor no partir ahí.
    if (best.lines.every((line) => line.length > 2)) options.push(best.lines);
  }
  return options;
}

const raggedness = (lines: readonly string[]): number =>
  Math.max(...lines.map(textWidth)) +
  lines.filter((line) => line.length <= 2).length * 10 +
  // "mesón / de trabajo" y no "mesón de / trabajo".
  lines.slice(0, -1).filter((line) => /(^|\s)(a|de|del|con|para|y)$/i.test(line)).length * 1.2;

function splits(words: readonly string[], count: number): string[][] {
  if (count === 1) return [[words.join(" ")]];
  const found: string[][] = [];
  for (let first = 1; first <= words.length - count + 1; first += 1) {
    const head = words.slice(0, first).join(" ");
    for (const rest of splits(words.slice(first), count - 1)) found.push([head, ...rest]);
  }
  return found;
}
