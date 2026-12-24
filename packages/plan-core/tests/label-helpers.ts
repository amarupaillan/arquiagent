import type { Equipment, Opening } from "@arquiagent/ops-schema";

import { convexContains, convexOverlap, type Point } from "../src/geometry.ts";
import { type Doc, type Drawing, emptyDoc } from "../src/index.ts";
import type { DrawingLabel } from "../src/labels.ts";

export type Box = [x: number, y: number, w: number, d: number];

export function addWall(doc: Doc, id: string, a: Point, b: Point, thickness = 200): void {
  doc.walls[id] = { id, a, b, thickness, kind: "existing" };
}

export function addEquipment(doc: Doc, id: string, label: string, box: Box, rotation = 0): void {
  const [x, y, w, d] = box;
  doc.equipment[id] = {
    id,
    label,
    position: { x: x + w / 2, y: y + d / 2 },
    rotation,
    footprint: { w, d },
    provisional: true,
  } as Equipment;
}

export function addOpening(doc: Doc, item: Partial<Opening> & { id: string }): void {
  doc.openings[item.id] = item as Opening;
}

/** Pieza de `width` × `depth` libres por dentro, con la esquina interior en el origen. */
export function room(width: number, depth: number, thickness = 200): Doc {
  const doc = emptyDoc();
  const h = thickness / 2;
  addWall(doc, "w1", { x: -h, y: -h }, { x: width + h, y: -h }, thickness);
  addWall(doc, "w2", { x: width + h, y: -h }, { x: width + h, y: depth + h }, thickness);
  addWall(doc, "w3", { x: width + h, y: depth + h }, { x: -h, y: depth + h }, thickness);
  addWall(doc, "w4", { x: -h, y: depth + h }, { x: -h, y: -h }, thickness);
  return doc;
}

/** La cocina del reclamo: mesón arriba con lavaplatos, cocina bajo campana y otro mesón a la derecha. */
export function crowdedKitchen(): Doc {
  const doc = room(5000, 4000);
  addOpening(doc, { id: "v1", wall_id: "w1", offset: 1850, width: 1500, type: "window" });
  addOpening(doc, {
    id: "p1",
    wall_id: "w3",
    offset: 3200,
    width: 900,
    type: "door",
    swing: "left",
    hinge: "start",
  });
  addEquipment(doc, "e1", "mesón", [0, 0, 5000, 600]);
  addEquipment(doc, "e2", "lavaplatos", [2200, 100, 600, 400]);
  addEquipment(doc, "e3", "cocina 4 platos", [3800, 0, 800, 600]);
  addEquipment(doc, "e4", "campana", [3700, 0, 1000, 700]);
  addEquipment(doc, "e5", "mesón", [4400, 600, 600, 2650]);
  doc.notes.n1 = { id: "n1", text: "COCINA", position: { x: 2200, y: 2450 }, stroke_ids: [] };
  return doc;
}

/**
 * Ancho real de cada texto, en altos de letra: medido con PIL sobre BarlowSemiCondensed-Medium.ttf,
 * el archivo que usa el PDF. Lo que no está aquí se mide por letra.
 */
export const REAL_WIDTH: Record<string, number> = {
  refrigerador: 4.815,
  plancha: 3.096,
  "plancha a": 3.767,
  "plancha a gas": 5.358,
  a: 0.471,
  "a gas": 2.062,
  gas: 1.391,
  freidora: 3.172,
  "freidora doble": 5.537,
  doble: 2.165,
  horno: 2.295,
  "horno convector": 6.488,
  convector: 3.993,
  lavafondos: 4.322,
  mesón: 2.627,
  "mesón de": 3.797,
  "mesón de trabajo": 6.811,
  de: 0.97,
  "de trabajo": 3.984,
  trabajo: 2.814,
  estante: 2.995,
  congelador: 4.415,
  salamandra: 4.596,
  máquina: 3.385,
  "máquina de": 4.555,
  "máquina de hielo": 6.656,
  "de hielo": 3.071,
  hielo: 1.901,
  lavaplatos: 4.03,
  cocina: 2.621,
  "cocina 4": 3.326,
  "cocina 4 platos": 5.956,
  "4": 0.505,
  "4 platos": 3.135,
  platos: 2.43,
  campana: 3.609,
  isla: 1.354,
  "mesón refrigerado": 7.301,
  refrigerado: 4.474,
  COCINA: 2.962,
  "1,75": 1.438,
  "5,00": 1.712,
  "20,0 m²": 2.955,
  LAVAFONDOS: 5.292,
};
/** Tope por letra de esa fuente para las palabras que se miden sin tabla. */
const LETTER = 0.47;

const widthOf = (text: string): number => REAL_WIDTH[text] ?? text.length * LETTER;

/** Rectángulo de un texto. `up` y `down`: cuánto sube y baja desde el centro, en altos de letra. */
function textBox(at: Point, width: number, up: number, down: number, angle: number): Point[] {
  const cos = Math.cos((angle * Math.PI) / 180);
  const sin = Math.sin((angle * Math.PI) / 180);
  const corners = [
    [-width / 2, -up],
    [width / 2, -up],
    [width / 2, down],
    [-width / 2, down],
  ] as const;
  return corners.map(([x, y]) => ({ x: at.x + x * cos - y * sin, y: at.y + x * sin + y * cos }));
}

/** La tinta del nombre: de la mayúscula del primer renglón a la cola del último. */
export function labelInk(label: DrawingLabel): Point[] {
  const { lines, size, at, angle } = label;
  const width = Math.max(...lines.map(widthOf)) * size;
  const half = ((lines.length - 1) / 2) * 1.15;
  return textBox(at, width, (half + 0.35) * size, (half + 0.55) * size, angle);
}

interface Named {
  name: string;
  points: Point[];
}

/** Texto de cada cota. `size` es el alto con que las dibuja la pantalla; sin él, las del papel. */
export function dimInk(drawing: Drawing, size?: number): Named[] {
  return drawing.dims.map((dim) => {
    const shown = (dim.value / 1000).toFixed(2).replace(".", ",");
    if (size === undefined) {
      const { at, size: own, angle } = dim.text;
      return {
        name: `cota ${shown}`,
        points: textBox(at, widthOf(shown) * own, 0.36 * own, 0.36 * own, angle),
      };
    }
    const dx = dim.line_b.x - dim.line_a.x;
    const dy = dim.line_b.y - dim.line_a.y;
    let angle = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (angle > 90) angle -= 180;
    if (angle <= -90.001) angle += 180;
    if (Math.abs(angle - 90) < 0.01) angle = -90;
    const own = Math.max(
      size * 0.62,
      Math.min(size, (Math.hypot(dx, dy) * 0.92) / (shown.length * 0.5)),
    );
    const at = { x: (dim.line_a.x + dim.line_b.x) / 2, y: (dim.line_a.y + dim.line_b.y) / 2 };
    return {
      name: `cota ${shown}`,
      points: textBox(at, widthOf(shown) * own, own, -0.25 * own, angle),
    };
  });
}

function noteInk(drawing: Drawing, size: number): Named[] {
  return drawing.notes.map((note) => {
    const width = Math.max(widthOf(note.text) * 1.15, note.area_m2 === undefined ? 0 : 2.955);
    const down = note.area_m2 === undefined ? 0.2 : 1.2;
    return {
      name: `nota ${note.text}`,
      points: textBox(note.at, width * size, 0.8 * size, down * size, 0),
    };
  });
}

const contains = (outer: readonly Point[], inner: readonly Point[]): boolean =>
  convexContains(outer, inner, 1);

/** Todo lo que está mal en los nombres de un plano, en palabras. Vacío: nada se pisa. */
export function labelProblems(
  drawing: Drawing,
  labels: ReadonlyArray<{ id: string; label: DrawingLabel }>,
  screenText?: number,
): string[] {
  const problems: string[] = [];
  const inks = labels.map(({ id, label }) => ({ id, label, ink: labelInk(label) }));
  const texts = [
    ...dimInk(drawing, screenText === undefined ? undefined : screenText * 0.92),
    ...noteInk(drawing, screenText ?? drawing.text_mm),
  ];
  const fixed: Named[] = [
    ...texts,
    ...drawing.walls.map((wall) => ({ name: `muro ${wall.id}`, points: wall.polygon })),
    ...drawing.openings.flatMap((item) => [
      { name: `vano ${item.id}`, points: item.gap },
      ...item.arcs.map((arc) => ({ name: `hoja ${item.id}`, points: sector(arc) })),
    ]),
  ];
  inks.forEach(({ id, label, ink }, index) => {
    const say = (what: string): void => {
      problems.push(`${id} (${label.lines.join(" ")}): ${what}`);
    };
    for (const other of inks.slice(index + 1)) {
      if (convexOverlap(ink, other.ink)) say(`pisa el nombre de ${other.id}`);
    }
    for (const other of fixed) if (convexOverlap(ink, other.points)) say(`pisa ${other.name}`);
    for (const item of drawing.equipment) {
      if (item.id === id || !convexOverlap(ink, item.polygon)) continue;
      if (!contains(item.polygon, ink)) say(`cruza el borde de ${item.id}`);
    }
    const own = drawing.equipment.find((item) => item.id === id);
    if (own === undefined) return say("no es de ningún equipo");
    if (contains(own.polygon, ink)) return;
    if (convexOverlap(own.polygon, ink)) say("cruza su propio borde");
    // Dos piezas encimadas comparten nombre: la línea guía la lleva la de abajo.
    const lead = label.joined_to === undefined ? id : label.joined_to;
    const leader = labels.find((other) => other.id === lead)?.label.leader;
    if (!leader) return say("quedó afuera sin línea guía");
    const target = drawing.equipment.find((item) => item.id === lead)?.polygon ?? [];
    if (!contains(target, [leader[0]])) say("la línea guía no llega a su equipo");
    for (const other of [...texts, ...inks.map((o) => ({ name: o.id, points: o.ink }))]) {
      if (convexOverlap(strip(leader[0], leader[1]), shrink(other.points))) {
        say(`la línea guía cruza ${other.name}`);
      }
    }
  });
  return problems;
}

function sector(arc: Drawing["openings"][number]["arcs"][number]): Point[] {
  const { center: c, from, to } = arc;
  const points = [c, from];
  for (const t of [0.25, 0.5, 0.75]) {
    const cos = Math.cos((t * Math.PI) / 2);
    const sin = Math.sin((t * Math.PI) / 2);
    points.push({
      x: c.x + (from.x - c.x) * cos + (to.x - c.x) * sin,
      y: c.y + (from.y - c.y) * cos + (to.y - c.y) * sin,
    });
  }
  return [...points, to];
}

/** Una línea como polígono de 1 mm de ancho. */
function strip(a: Point, b: Point): Point[] {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const n = { x: (-(b.y - a.y) / length) * 0.5, y: ((b.x - a.x) / length) * 0.5 };
  return [
    { x: a.x + n.x, y: a.y + n.y },
    { x: b.x + n.x, y: b.y + n.y },
    { x: b.x - n.x, y: b.y - n.y },
    { x: a.x - n.x, y: a.y - n.y },
  ];
}

function shrink(points: readonly Point[]): Point[] {
  const c = {
    x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
    y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
  };
  return points.map((p) => ({ x: c.x + (p.x - c.x) * 0.96, y: c.y + (p.y - c.y) * 0.9 }));
}

export const placedLabels = (drawing: Drawing): Array<{ id: string; label: DrawingLabel }> =>
  drawing.equipment.map((item) => ({ id: item.id, label: item.text }));

const NAMES = [
  "refrigerador",
  "plancha a gas",
  "freidora doble",
  "horno convector",
  "lavafondos",
  "mesón de trabajo",
  "estante",
  "congelador",
  "salamandra",
  "máquina de hielo",
];

/** Generador simple con semilla: la misma cocina en cualquier computador. */
export function randomKitchen(seed: number): Doc {
  let state = seed * 2654435761;
  const next = (): number => {
    state = (Math.imul(state ^ (state >>> 15), 2246822519) + 0x9e3779b9) >>> 0;
    return state / 2 ** 32;
  };
  const between = (a: number, b: number): number => a + Math.round((next() * (b - a)) / 50) * 50;
  const width = between(3000, 8000);
  const depth = between(2800, 6000);
  const doc = room(width, depth);
  addOpening(doc, {
    id: "p1",
    wall_id: "w3",
    offset: between(300, width - 1200),
    width: 900,
    type: "door",
    swing: next() < 0.5 ? "left" : "right",
  });
  addOpening(doc, {
    id: "v1",
    wall_id: "w1",
    offset: between(300, width - 1500),
    width: 1200,
    type: "window",
  });
  doc.notes.n1 = {
    id: "n1",
    text: "COCINA",
    position: { x: width / 2, y: depth / 2 },
    stroke_ids: [],
  };

  const total = 3 + Math.floor(next() * 10);
  const floor: Box[] = [];
  const free = ([x, y, w, d]: Box): boolean =>
    floor.every(([a, b, c, e]) => x >= a + c || a >= x + w || y >= b + e || b >= y + d);
  let count = 0;
  const add = (label: string, box: Box): void => {
    count += 1;
    addEquipment(doc, `e${String(count).padStart(2, "0")}`, label, box);
  };

  const counter: Box = [0, 0, width, 600];
  floor.push(counter);
  add("mesón", counter);
  add("lavaplatos", [between(100, width / 2 - 700), 100, 600, 400]);
  const x = between(width / 2, width - 900);
  add("cocina 4 platos", [x, 0, 800, 600]);
  if (total > 3) add("campana", [x - 100, 0, 1000, 700]);
  for (let tries = 0; count < total && tries < 60; tries += 1) {
    const [w, d] = [between(400, 1500), between(400, 900)];
    const upright = next() < 0.4;
    const [bw, bd] = upright ? [d, w] : [w, d];
    const spots: Box[] = [
      [0, between(600, depth - bd), bw, bd],
      [width - bw, between(600, depth - bd), bw, bd],
      [between(0, width - bw), depth - bd, bw, bd],
      [between(0, width - bw), between(1200, depth - bd), bw, bd],
    ];
    const box = spots[Math.floor(next() * spots.length)] as Box;
    if (box[0] < 0 || box[1] < 600 || !free(box)) continue;
    floor.push(box);
    add(NAMES[Math.floor(next() * NAMES.length)] as string, box);
  }
  return doc;
}

/**
 * Un plano grande inventado, tan cargado como uno real: recintos en fila con dos corridas de equipos
 * pegados y una isla al medio. Con la letra que le toca a un plano así, casi ningún nombre cabe adentro.
 */
export function bigKitchen(count: number): Doc {
  const doc = emptyDoc();
  const [roomW, roomD, perRoom] = [6000, 5000, 20];
  const rooms = Math.ceil(count / perRoom);
  const columns = Math.ceil(Math.sqrt(rooms));
  let placed = 0;
  for (let r = 0; r < rooms; r += 1) {
    const [x, y] = [(r % columns) * roomW, Math.floor(r / columns) * roomD];
    addWall(doc, `t${r}`, { x, y }, { x: x + roomW, y }, 150);
    addWall(doc, `l${r}`, { x, y }, { x, y: y + roomD }, 150);
    if (r % columns === columns - 1 || r === rooms - 1) {
      addWall(doc, `r${r}`, { x: x + roomW, y }, { x: x + roomW, y: y + roomD }, 150);
    }
    if (r + columns >= rooms) {
      addWall(doc, `b${r}`, { x, y: y + roomD }, { x: x + roomW, y: y + roomD }, 150);
    }
    for (let i = 0; i < perRoom && placed < count; i += 1, placed += 1) {
      const name = NAMES[(placed * 7) % NAMES.length] as string;
      const rotation = i % 5 === 4 ? 3 : 0;
      const at: Box =
        i < 8
          ? [x + 100 + i * 700, y + 100, 680, 700]
          : i < 16
            ? [x + 100 + (i - 8) * 700, y + roomD - 800, 680, 700]
            : [x + 1200 + (i - 16) * 900, y + 2100, 880, 800];
      addEquipment(doc, `e${String(placed).padStart(3, "0")}`, name, at, rotation);
    }
  }
  return doc;
}
