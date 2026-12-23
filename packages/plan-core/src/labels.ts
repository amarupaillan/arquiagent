import {
  add,
  convexContains,
  convexDistance,
  convexOverlap,
  dist,
  dot,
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

/** Polígono convexo con su caja, para descartar rápido lo que está lejos. */
interface Shape {
  points: readonly Point[];
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Es su propia caja: basta con comparar cajas. */
  straight: boolean;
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
  return (p.straight && q.straight) || convexOverlap(p.points, q.points);
}

/** Lo que hay cerca de una figura, sin mirar el plano entero. */
type Near<T> = (shape: Shape) => readonly T[];

/** Cuadros por lado. En un plano chico da lo mismo; en uno grande se mira una fracción. */
const CELLS = 24;

/** Reparte las figuras en cuadros. Lo que devuelve incluye todo lo que toca la caja, y algo más. */
function nearIn<T>(items: readonly T[], shape: (item: T) => Shape): Near<T> {
  const all = items.map(shape);
  const x0 = Math.min(...all.map((s) => s.x0));
  const y0 = Math.min(...all.map((s) => s.y0));
  const side = Math.max(1, ...all.map((s) => Math.max(s.x1 - x0, s.y1 - y0))) / CELLS;
  const cell = (value: number, from: number): number =>
    Math.min(CELLS - 1, Math.max(0, Math.floor((value - from) / side)));
  const cells = Array.from({ length: CELLS * CELLS }, (): number[] => []);
  const each = (s: Shape, visit: (index: number) => void): void => {
    for (let x = cell(s.x0, x0); x <= cell(s.x1, x0); x += 1) {
      for (let y = cell(s.y0, y0); y <= cell(s.y1, y0); y += 1) visit(y * CELLS + x);
    }
  };
  all.forEach((s, index) => each(s, (at) => cells[at]?.push(index)));
  // En qué búsqueda se vio cada una por última vez: así ninguna sale repetida.
  const seen = new Uint32Array(items.length);
  let search = 0;
  return (s) => {
    search += 1;
    const found: T[] = [];
    each(s, (at) => {
      for (const index of cells[at] ?? []) {
        if (seen[index] === search) continue;
        seen[index] = search;
        found.push(items[index] as T);
      }
    });
    return found;
  };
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
}

interface World {
  fixed: Shape[];
  /** Los textos que no se mueven: una línea guía tampoco los cruza. */
  texts: Shape[];
  walls: Shape[];
  equipment: Array<{ item: LabelledItem; shape: Shape }>;
  limits: Shape;
  sizes: LabelSizes;
  /** Lo mismo, buscando solo alrededor. */
  near: { fixed: Near<Shape>; walls: Near<Shape>; equipment: Near<World["equipment"][number]> };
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
export function placeLabels(scene: LabelScene, sizes: LabelSizes): DrawingLabel[] {
  const equipment = scene.equipment.map((item) => ({ item, shape: shapeOf(item.polygon) }));
  const fixed = fixedShapes(scene, sizes);
  const same = (shape: Shape): Shape => shape;
  const walls = scene.walls.map((wall) => shapeOf(wall.polygon));
  const world: World = {
    fixed,
    texts: textShapes(scene, sizes),
    walls,
    equipment,
    near: {
      fixed: nearIn(fixed, same),
      walls: nearIn(walls, same),
      equipment: nearIn(equipment, (entry) => entry.shape),
    },
    limits: hull([...fixed, ...equipment.map((entry) => entry.shape)]),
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

const centreOf = (shape: Shape): Point => ({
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
  const edge = directionOf(own.points);
  const tilt = readable((Math.atan2(edge.y, edge.x) * 180) / Math.PI);
  const angles = tilt === 0 || tilt === -90 ? [0, -90] : [0, tilt, readable(tilt + 90)];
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
        const rivals = world.equipment
          .filter(({ item, shape }) => !unit.members.includes(item) && hits(shape, own))
          .map(({ shape }) => shape.points.map((p) => sub(p, center)));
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

function outsideSpots(unit: Unit, world: World): Spot[] {
  const own = unit.shapes[0] as Shape;
  const all = hull(unit.shapes);
  const { label, min } = world.sizes;
  const sizes = label > min * 1.02 ? [label, min] : [Math.max(label, min)];
  const spots: Spot[] = [];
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
            spots.push(outsideSpot(unit, own, lines, size, text, at, world, step * 0.45));
          }
        }
      }
    }
  }
  return spots;
}

/** Afuera hay espacio: basta con probar en un renglón o en dos. */
function outsideLayouts(unit: Unit): string[][][] {
  const options = unit.members.map((item) => wraps(item.label));
  const pick = (count: number): string[][] =>
    options.map((own) => own[Math.min(count, own.length) - 1] as string[]);
  const [one, two] = [pick(1), pick(2)];
  return extraLines(two) > 0 ? [one, two] : [one];
}

function outsideSpot(
  unit: Unit,
  own: Shape,
  lines: string[][],
  size: number,
  { width, height }: { width: number; height: number },
  at: Point,
  world: World,
  taste: number,
): Spot {
  const shape = box(at, width + size * 0.3, height + size * 0.1, 0);
  const leader = leaderOf(own, unit.members[0]?.overhead === true, shape, size);
  const { limits } = world;
  const beyond =
    Math.max(0, limits.x0 - shape.x0, shape.x1 - limits.x1) +
    Math.max(0, limits.y0 - shape.y0, shape.y1 - limits.y1);
  const base =
    OUTSIDE +
    taste +
    extraLines(lines) * 0.5 +
    dist(leader[0], leader[1]) / size +
    (beyond > 0 ? 4 + beyond / size : 0);
  return { lines, size, angle: 0, at, shape, leader, leaderShape: null, base };
}

/**
 * Lo que cuesta un lugar por lo que ya está dibujado ahí. Si los choques ya lo dejan en `limit` o más,
 * no sigue contando: devuelve lo que lleva, que alcanza para descartarlo, y no lo recuerda.
 */
function costOf(unit: Unit, spot: Spot, world: World, limit = Infinity): number {
  if (spot.cost !== undefined) return spot.cost;
  const { shape, leader, size } = spot;
  let clashes = staticClashes(unit, shape, world, leader === null);
  let cost = spot.base;
  if (leader !== null) {
    const leaderShape = strip(leader[0], leader[1], size * 0.05);
    spot.leaderShape = leaderShape;
    if (spot.base + clashes * CLASH >= limit) return spot.base + clashes * CLASH;
    for (const text of world.texts) {
      if (!hits(leaderShape, text)) continue;
      clashes += 1;
      if (spot.base + clashes * CLASH >= limit) return spot.base + clashes * CLASH;
    }
    if (world.near.walls(leaderShape).some((wall) => hits(leaderShape, wall))) cost += 14;
    for (const { item, shape: other } of world.near.equipment(leaderShape)) {
      if (unit.members.includes(item) || !hits(leaderShape, other)) continue;
      cost += holds(other, unit.shapes[0] as Shape, 1) ? 0 : 2;
    }
  }
  spot.cost = clashes * CLASH + cost + (clashes > 0 ? 0 : crowding(unit, shape, world, size));
  return spot.cost;
}

/** Del equipo al texto por el camino más corto. Parte un poco adentro, para que se vea de quién es. */
function leaderOf(own: Shape, overhead: boolean, text: Shape, size: number): [Point, Point] {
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

/** Cosas quietas que pisa un texto: muros, vanos, cotas, notas y bordes de otros equipos. */
function staticClashes(unit: Unit, shape: Shape, world: World, inside: boolean): number {
  let clashes = 0;
  for (const other of world.near.fixed(shape)) if (hits(shape, other)) clashes += 1;
  const own = unit.shapes[0] as Shape;
  for (const { item, shape: other } of world.near.equipment(shape)) {
    if (!hits(shape, other)) continue;
    if (unit.members.includes(item)) {
      if (!inside) clashes += 1;
      continue;
    }
    // Entero dentro de otro equipo solo se entiende si ese otro lo sostiene o cuelga encima.
    const covered = holds(other, shape, 0);
    if (!covered || !(item.overhead || holds(other, own, 1))) clashes += 1;
  }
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
  for (const { item, shape: other } of world.near.equipment(around)) {
    if (unit.members.includes(item) || !hits(around, other)) continue;
    if (hits(shape, other)) {
      if (item.overhead) cost += 1.5;
      continue;
    }
    // Los vecinos importan si están encima de este equipo o si el nombre va afuera.
    if (hits(other, own) || !hits(shape, own)) near = Math.min(near, gapOf(shape, other));
  }
  return cost + (near < reach ? (1 - near / reach) * 0.8 : 0);
}

function gapOf(p: Shape, q: Shape): number {
  if (!p.straight || !q.straight) return convexDistance(p.points, q.points);
  return Math.hypot(Math.max(0, p.x0 - q.x1, q.x0 - p.x1), Math.max(0, p.y0 - q.y1, q.y0 - p.y1));
}

// ---------- Elección ----------

/** Desde aquí un equipo tiene lugar de sobra y da lo mismo cuánto. */
const PLENTY = 12;

/** Elige un lugar para cada nombre. Los que tienen menos donde ponerse eligen primero. */
function settle(units: readonly Unit[], world: World): Map<Unit, Spot> {
  const chosen = new Map<Unit, Spot>();
  const inside = new Map(units.map((unit) => [unit, sorted(insideSpots(unit, world))]));
  // Los de afuera se buscan solo si adentro no quedó un buen lugar, y una sola vez.
  const once = (search: (unit: Unit, world: World) => Spot[]): ((unit: Unit) => Spot[]) => {
    const known = new Map<Unit, Spot[]>();
    return (unit) => {
      const spots = known.get(unit) ?? sorted(search(unit, world));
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
  const choose = (unit: Unit): Choice | undefined => {
    const taken = [...chosen].filter(([other]) => other !== unit).map(([, spot]) => spot);
    let best = cheapest(unit, inside.get(unit) ?? [], taken, world);
    if (best === undefined || best.cost > OUTSIDE) {
      best = cheapest(unit, outsideOf(unit), taken, world, best);
    }
    // Lo que todavía choca busca en todo el plano, y si hace falta más allá de sus cotas.
    if (best === undefined || best.cost >= CLASH) {
      best = cheapest(unit, farOf(unit), taken, world, best);
    }
    return best;
  };

  for (let round = 0; round <= ROUNDS; round += 1) {
    let changed = false;
    for (const unit of order) {
      const best = choose(unit);
      if (best === undefined || best.spot === chosen.get(unit)) continue;
      chosen.set(unit, best.spot);
      changed = true;
    }
    if (!changed) break;
  }
  return chosen;
}

const sorted = (spots: Spot[]): Spot[] => spots.sort((p, q) => p.base - q.base);

interface Choice {
  spot: Spot;
  cost: number;
}

/** El mejor lugar dado lo que ya eligieron los demás. `spots` viene de menor a mayor `base`. */
function cheapest(
  unit: Unit,
  spots: readonly Spot[],
  taken: readonly Spot[],
  world: World,
  start?: Choice,
): Choice | undefined {
  let best = start;
  for (const spot of spots) {
    if (best !== undefined && spot.base >= best.cost) break;
    // Con lo que ya se sabe que pierde no se sigue: en un plano grande es casi todo el trabajo.
    const limit = best?.cost ?? Infinity;
    const alone = costOf(unit, spot, world, limit);
    if (alone >= limit) continue;
    const cost = alone + costAmong(spot, taken, limit - alone);
    if (best === undefined || cost < best.cost) best = { spot, cost };
  }
  return best;
}

/** Choques con los nombres y las líneas guía ya puestos. Al llegar a `limit` ya no cuenta más. */
function costAmong(spot: Spot, taken: readonly Spot[], limit: number): number {
  let cost = 0;
  for (const other of taken) {
    if (cost >= limit) break;
    if (hits(spot.shape, other.shape)) cost += CLASH;
    if (other.leaderShape !== null && hits(spot.shape, other.leaderShape)) cost += CLASH;
    if (spot.leaderShape === null) continue;
    if (hits(spot.leaderShape, other.shape)) cost += CLASH;
    if (other.leaderShape !== null && hits(spot.leaderShape, other.leaderShape)) cost += 8;
  }
  return cost;
}

/** Una grilla sobre todo el plano y un poco más: afuera de las cotas siempre hay lugar. */
function farSpots(unit: Unit, world: World): Spot[] {
  const own = unit.shapes[0] as Shape;
  const size = world.sizes.min;
  const { limits } = world;
  const spots: Spot[] = [];
  for (const lines of outsideLayouts(unit)) {
    const text = measure(lines, size);
    const { width, height } = text;
    const [mx, my] = [width / 2 + size * 6, height / 2 + size * 6];
    const stepX = Math.max(size, (limits.x1 - limits.x0 + 2 * mx) / 32);
    const stepY = Math.max(size, (limits.y1 - limits.y0 + 2 * my) / 32);
    for (let x = limits.x0 - mx; x <= limits.x1 + mx; x += stepX) {
      for (let y = limits.y0 - my; y <= limits.y1 + my; y += stepY) {
        spots.push(outsideSpot(unit, own, lines, size, text, { x, y }, world, 0.45));
      }
    }
  }
  return spots;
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
