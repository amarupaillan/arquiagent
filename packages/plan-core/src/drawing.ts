import type { Opening, OpeningType, Wall, WallKind } from "@arquiagent/ops-schema";

import type { Doc } from "./doc.ts";
import { sortedIds } from "./doc.ts";
import {
  add,
  convexOverlap,
  cross,
  dist,
  dot,
  EPS,
  equipmentPolygon,
  leftNormal,
  type Point,
  scale,
  sub,
  unit,
  wallPolygon,
  wallSpanPolygon,
} from "./geometry.ts";
import { type InteriorRoom, interiorRooms, type RoomSide } from "./interior.ts";
import {
  type DimText,
  type DrawingLabel,
  isInside,
  isOverhead,
  placeDims,
  placeLabels,
  placeNote,
  textBounds,
} from "./labels.ts";
import { type DrawingLevel, drawLevels } from "./levels/draw.ts";
import { resolveRef } from "./refs.ts";
import { type DrawingService, drawServices } from "./services/draw.ts";

/**
 * El plano como figuras simples (polígonos, líneas, arcos, cotas y textos), en mm y con Y hacia
 * abajo (D31). La pantalla, el DXF y el PDF dibujan esto mismo: así los tres muestran lo mismo.
 */
export interface Drawing {
  bounds: { min_x: number; min_y: number; max_x: number; max_y: number };
  /** Alto de texto recomendado, mm. */
  text_mm: number;
  walls: Array<{ id: string; kind: WallKind; polygon: Point[]; joints: Point[][] }>;
  openings: DrawingOpening[];
  soffits: Array<{ id: string; polygon: Point[] }>;
  equipment: Array<{
    id: string;
    polygon: Point[];
    label: string;
    center: Point;
    rotation: number;
    w: number;
    d: number;
    /** Va colgado sobre otros equipos, como una campana: se dibuja segmentado. */
    overhead: boolean;
    text: DrawingLabel;
  }>;
  dims: DrawingDim[];
  /** `area_m2`: superficie libre del recinto que nombra la nota. */
  notes: Array<{ id: string; at: Point; text: string; area_m2?: number }>;
  rooms: Array<{ id: string; polygon: Point[]; area_m2: number }>;
  /** Puntos de instalaciones. Solo está si hay. */
  services?: DrawingService[];
  /** Pisos a otra altura. Solo está si hay. */
  levels?: DrawingLevel[];
}

export interface DrawingOpening {
  id: string;
  type: OpeningType;
  /** Tramo de muro que se abre. */
  gap: Point[];
  lines: Array<[Point, Point]>;
  /** Barrido de cada hoja: cuarto de círculo de `from` a `to` con centro en la bisagra. */
  arcs: Array<{ center: Point; from: Point; to: Point; radius: number }>;
}

export interface DrawingDim {
  /** Puntos medidos. */
  a: Point;
  b: Point;
  /** Línea de cota. */
  line_a: Point;
  line_b: Point;
  value: number;
  /** Dónde va el número: al medio de la línea o, si el tramo es corto, donde no pise a otro. */
  text: DimText;
}

type Measured = Omit<DrawingDim, "text">;

const MIN_DIM_MM = 1;
const SAME_LENGTH_MM = 5;
const BEHIND_WALL_MM = 100;

export interface DrawingOptions {
  /** Alto de letra en mm del modelo. Sin él se elige uno que se lea bien en pantalla. */
  textMm?: number;
  /** Alto de letra bajo el cual ya no se lee. Sin él, un 82 % del normal. */
  minTextMm?: number;
}

/** El plano sin los nombres de los equipos, que son lo caro de acomodar. */
export type Draft = Omit<Drawing, "equipment"> & {
  equipment: Array<Omit<Drawing["equipment"][number], "text">>;
};

export function planDrawing(doc: Doc, options: DrawingOptions = {}): Drawing {
  return labelDrawing(draftDrawing(doc, options), options);
}

const minOf = (textMm: number, options: DrawingOptions): number =>
  options.minTextMm ?? textMm * 0.82;

/** Pone los nombres y agranda los límites si alguno quedó más afuera que las cotas. */
export function labelDrawing(draft: Draft, options: DrawingOptions = {}): Drawing {
  const { text_mm: textMm, bounds } = draft;
  const sizes = { label: textMm * 0.9, min: minOf(textMm, options), note: textMm };
  const labels = placeLabels({ ...draft, symbols: symbolsOf(draft) }, sizes);
  const pad = textMm * 0.3;
  const used = boundsOf([
    { x: bounds.min_x + pad, y: bounds.min_y + pad },
    { x: bounds.max_x - pad, y: bounds.max_y - pad },
    ...labels.flatMap(textBounds),
  ]);
  return {
    ...draft,
    bounds: {
      min_x: used.min_x - pad,
      min_y: used.min_y - pad,
      max_x: used.max_x + pad,
      max_y: used.max_y + pad,
    },
    equipment: draft.equipment.map((item, index) => ({
      ...item,
      text: labels[index] as DrawingLabel,
    })),
  };
}

/** Lo que ocupan en el papel los puntos de instalaciones y las alturas del piso. */
export const symbolsOf = (draft: Pick<Drawing, "services" | "levels">): { polygon: Point[] }[] => [
  ...(draft.services ?? []).map(({ center, radius }) => ({ polygon: squareAt(center, radius) })),
  ...(draft.levels ?? []).map(({ text }) => ({ polygon: text.box })),
];

const squareAt = ({ x, y }: Point, r: number): Point[] => [
  { x: x - r, y: y - r },
  { x: x + r, y: y - r },
  { x: x + r, y: y + r },
  { x: x - r, y: y + r },
];

export function draftDrawing(doc: Doc, options: DrawingOptions = {}): Draft {
  const walls = sortedIds(doc.walls).map((id) => doc.walls[id] as Wall);
  const rooms = interiorRooms(doc);
  const shapes = walls.map((wall) => ({
    id: wall.id,
    kind: wall.kind,
    polygon: wallPolygon(wall),
    joints: jointsOf(wall, walls),
  }));
  const placed = sortedIds(doc.equipment).map((id) => {
    const item = doc.equipment[id];
    if (item === undefined) throw new Error("equipo inexistente");
    return {
      id,
      polygon: equipmentPolygon(item),
      label: item.label,
      center: { x: item.position.x, y: item.position.y },
      rotation: item.rotation,
      w: item.footprint.w,
      d: item.footprint.d,
      overhead: isOverhead(item.label),
    };
  });
  const soffits = sortedIds(doc.soffits).map((id) => ({
    id,
    polygon: (doc.soffits[id]?.polygon ?? []).map((p) => ({ x: p.x, y: p.y })),
  }));
  const notes: Drawing["notes"] = sortedIds(doc.notes).map((id) => {
    const note = doc.notes[id];
    return {
      id,
      at: { x: note?.position.x ?? 0, y: note?.position.y ?? 0 },
      text: note?.text ?? "",
    };
  });
  const named = new Map<Drawing["notes"][number], InteriorRoom>();
  for (const room of rooms) {
    const name = notes.find((note) => !named.has(note) && isInside(note.at, room.polygon));
    if (name === undefined) continue;
    name.area_m2 = room.area_m2;
    named.set(name, room);
  }

  const body = [
    ...shapes.flatMap((shape) => shape.polygon),
    ...placed.flatMap((item) => item.polygon),
    ...soffits.flatMap((item) => item.polygon),
    ...notes.map((note) => note.at),
  ];
  const bodyBounds = boundsOf(body);
  const span = Math.max(
    bodyBounds.max_x - bodyBounds.min_x,
    bodyBounds.max_y - bodyBounds.min_y,
    1,
  );
  const textMm = options.textMm ?? Math.round(Math.min(500, Math.max(130, span * 0.026)));

  const openings = sortedIds(doc.openings)
    .map((id) => openingShape(doc, doc.openings[id] as Opening))
    .filter((item): item is DrawingOpening => item !== undefined);
  const measured: Measured[] = [
    ...automaticDims(
      doc,
      rooms,
      placed.map((item) => item.polygon),
      textMm,
    ),
    ...ownDims(doc),
  ];
  const texts = placeDims(measured, textMm, minOf(textMm, options));
  const dims = measured.map((dim, index) => ({ ...dim, text: texts[index] as DimText }));
  for (const room of rooms) {
    const name = notes.find((note) => named.get(note) === room);
    if (name === undefined) continue;
    const scene = { walls: shapes, openings, soffits, equipment: placed, dims };
    name.at = placeNote(name, room.polygon, scene, textMm);
  }
  const services = drawServices(doc, textMm);
  const levels = drawLevels(doc, rooms, {
    textMm,
    busy: [
      ...placed.map((item) => item.polygon),
      ...services.map(({ center, radius }) => squareAt(center, radius)),
      ...services.flatMap(({ run, links }) => [...(run ? [run] : []), ...links]),
      ...notes.map((note) => squareAt(note.at, textMm)),
    ],
    walls: shapes.map((wall) => wall.polygon),
  });
  const margin = textMm * 2.2;
  const all = boundsOf([
    ...body,
    ...openings.flatMap((item) => [...item.gap, ...item.lines.flat()]),
    ...dims.flatMap((dim) => [dim.line_a, dim.line_b]),
    ...services.flatMap((item) => [...squareAt(item.center, item.radius), ...(item.run ?? [])]),
    ...levels.flatMap((item) => item.polygon),
  ]);

  return {
    bounds: {
      min_x: all.min_x - margin,
      min_y: all.min_y - margin,
      max_x: all.max_x + margin,
      max_y: all.max_y + margin,
    },
    text_mm: textMm,
    walls: shapes,
    openings,
    soffits,
    equipment: placed,
    dims,
    notes,
    rooms: rooms.map((room) => ({ id: room.id, polygon: room.polygon, area_m2: room.area_m2 })),
    ...(services.length > 0 ? { services } : {}),
    ...(levels.length > 0 ? { levels } : {}),
  };
}

// ---------- Muros ----------

/** Relleno de las esquinas: el rectángulo de cada muro termina en el eje del otro y deja una muesca. */
function jointsOf(wall: Wall, walls: readonly Wall[]): Point[][] {
  const joints: Point[][] = [];
  for (const end of ["a", "b"] as const) {
    const at = wall[end];
    const away = unit(sub(end === "a" ? wall.b : wall.a, at));
    for (const other of walls) {
      // Cada esquina la dibuja un solo muro, y un muro por demoler no cierra esquinas.
      if (other.id <= wall.id || other.kind !== wall.kind) continue;
      for (const otherEnd of ["a", "b"] as const) {
        if (dist(other[otherEnd], at) > 1) continue;
        const otherAway = unit(sub(otherEnd === "a" ? other.b : other.a, other[otherEnd]));
        const joint = jointPolygon(at, away, wall.thickness / 2, otherAway, other.thickness / 2);
        if (joint !== undefined) joints.push(joint);
      }
    }
  }
  return joints;
}

function jointPolygon(
  at: Point,
  u: Point,
  halfU: number,
  v: Point,
  halfV: number,
): Point[] | undefined {
  const turn = cross(u, v);
  if (Math.abs(turn) < 0.05) return undefined;
  // Normales que miran hacia fuera de la esquina (lejos del otro muro).
  const nu = scale(leftNormal(u), turn > 0 ? -1 : 1);
  const nv = scale(leftNormal(v), turn > 0 ? 1 : -1);
  const p = add(at, scale(nu, halfU));
  const q = add(at, scale(nv, halfV));
  const t = cross(sub(q, p), v) / turn;
  const tip = add(p, scale(u, t));
  const limit = 4 * Math.max(halfU, halfV);
  return dist(tip, at) > limit ? [at, p, q] : [at, p, tip, q];
}

// ---------- Vanos ----------

function openingShape(doc: Doc, opening: Opening): DrawingOpening | undefined {
  const wall = doc.walls[opening.wall_id];
  if (wall === undefined) return undefined;
  const u = unit(sub(wall.b, wall.a));
  const n = leftNormal(u);
  const half = scale(n, wall.thickness / 2);
  const start = add(wall.a, scale(u, opening.offset));
  const end = add(start, scale(u, opening.width));
  const shape: DrawingOpening = {
    id: opening.id,
    type: opening.type,
    gap: wallSpanPolygon(wall, opening.offset, opening.offset + opening.width),
    lines: [
      [add(start, half), sub(start, half)],
      [add(end, half), sub(end, half)],
    ],
    arcs: [],
  };
  if (opening.type === "window") {
    const third = scale(n, wall.thickness / 6);
    shape.lines.push(
      [add(start, half), add(end, half)],
      [sub(start, half), sub(end, half)],
      [add(start, third), add(end, third)],
      [sub(start, third), sub(end, third)],
    );
    return shape;
  }
  if (opening.type === "pass") return shape;

  const side = scale(n, opening.swing === "right" ? -1 : 1);
  const leaf = (hinge: Point, closed: Point): void => {
    const radius = dist(hinge, closed);
    const open = add(hinge, scale(side, radius));
    shape.lines.push([hinge, open]);
    shape.arcs.push({ center: hinge, from: open, to: closed, radius });
  };
  if (opening.swing === "double") {
    const middle = add(start, scale(u, opening.width / 2));
    leaf(start, middle);
    leaf(end, middle);
  } else if ((opening.hinge ?? (opening.swing === "right" ? "end" : "start")) === "end") {
    leaf(end, start);
  } else {
    leaf(start, end);
  }
  return shape;
}

// ---------- Cotas ----------

/**
 * Cotas que salen solas del plano: el largo libre de cada lado y, donde hay puertas o ventanas, la
 * cadena esquina–vano–esquina. No se guardan: si el plano cambia, cambian con él.
 */
function automaticDims(
  doc: Doc,
  rooms: readonly InteriorRoom[],
  furniture: readonly Point[][],
  textMm: number,
): Measured[] {
  const dims: Measured[] = [];
  const near = textMm * 1.9;
  const marksOf = openingMarks(doc, rooms, furniture, near);
  for (const room of rooms) {
    const measured: RoomSide[] = [];
    const sides = room.sides
      .map((side) => ({ side, exterior: isExterior(side, room, rooms) }))
      .sort(
        (p, q) =>
          Number(q.exterior) - Number(p.exterior) ||
          rank(p.side) - rank(q.side) ||
          p.side.a.x - q.side.a.x,
      );
    for (const { side, exterior } of sides) {
      const direction = unit(sub(side.b, side.a));
      const at = (level: number): Point =>
        exterior
          ? scale(side.inward, -(side.thickness + near * level))
          : scale(side.inward, near * (level - 0.35));
      const marks = marksOf.get(side) ?? [];
      if (marks.length > 0) {
        chain([0, ...marks, side.length]).forEach(([from, to]) => {
          dims.push(dimBetween(side.a, direction, from, to, at(1)));
        });
      }
      const repeated = measured.some(
        (other) =>
          Math.abs(other.length - side.length) <= SAME_LENGTH_MM &&
          Math.abs(cross(unit(sub(other.b, other.a)), direction)) < 1e-3,
      );
      if (repeated || side.length < MIN_DIM_MM) continue;
      measured.push(side);
      dims.push(dimBetween(side.a, direction, 0, side.length, at(marks.length > 0 ? 2 : 1)));
    }
  }
  return dims;
}

/** Un lado da al exterior si detrás de su muro no hay otro recinto. */
function isExterior(side: RoomSide, room: InteriorRoom, rooms: readonly InteriorRoom[]): boolean {
  const along = sub(side.b, side.a);
  return [0.1, 0.5, 0.9].every((part) => {
    const behind = add(
      add(side.a, scale(along, part)),
      scale(side.inward, -(side.thickness + BEHIND_WALL_MM)),
    );
    return rooms.every((other) => other === room || !isInside(behind, other.polygon));
  });
}

/** Orden de las cotas: primero arriba y a la izquierda. */
function rank(side: RoomSide): number {
  const horizontal = Math.abs(side.b.x - side.a.x) >= Math.abs(side.b.y - side.a.y);
  return horizontal ? side.a.y + side.b.y : side.a.x + side.b.x;
}

/**
 * Dónde parte y termina cada vano a lo largo de un lado. Una puerta entre dos recintos se acota una
 * sola vez, del lado con menos cosas en el camino: primero importan los equipos, después la hoja.
 */
function openingMarks(
  doc: Doc,
  rooms: readonly InteriorRoom[],
  furniture: readonly Point[][],
  depth: number,
): Map<RoomSide, number[]> {
  const chosen = new Map<string, { side: RoomSide; from: number; to: number; cost: number }>();
  for (const side of rooms.flatMap((room) => room.sides)) {
    const direction = unit(sub(side.b, side.a));
    const inner = scale(side.inward, depth);
    const strip = [side.a, side.b, add(side.b, inner), add(side.a, inner)];
    const crowd = furniture.filter((polygon) => convexOverlap(strip, polygon)).length;
    for (const id of sortedIds(doc.openings)) {
      const opening = doc.openings[id] as Opening;
      const wall = doc.walls[opening.wall_id];
      if (wall === undefined || !side.wall_ids.includes(wall.id)) continue;
      const along = unit(sub(wall.b, wall.a));
      const start = add(wall.a, scale(along, opening.offset));
      const end = add(start, scale(along, opening.width));
      const from = dot(sub(start, side.a), direction);
      const to = dot(sub(end, side.a), direction);
      if (Math.min(from, to) < -1 || Math.max(from, to) > side.length + 1) continue;
      const leaf = scale(leftNormal(along), opening.swing === "right" ? -1 : 1);
      const swept = opening.type === "door" && dot(leaf, side.inward) > 0;
      const cost = crowd * 2 + Number(swept);
      if (cost < (chosen.get(id)?.cost ?? Infinity)) chosen.set(id, { side, from, to, cost });
    }
  }
  const marks = new Map<RoomSide, number[]>();
  for (const { side, from, to } of chosen.values()) {
    marks.set(side, [...(marks.get(side) ?? []), from, to]);
  }
  return marks;
}

function chain(marks: readonly number[]): Array<[number, number]> {
  const sorted = [...marks].sort((x, y) => x - y);
  const pairs: Array<[number, number]> = [];
  for (let i = 0; i + 1 < sorted.length; i += 1) {
    const from = sorted[i] as number;
    const to = sorted[i + 1] as number;
    if (to - from >= MIN_DIM_MM) pairs.push([from, to]);
  }
  return pairs;
}

function dimBetween(
  origin: Point,
  direction: Point,
  from: number,
  to: number,
  offset: Point,
): Measured {
  const a = add(origin, scale(direction, from));
  const b = add(origin, scale(direction, to));
  return { a, b, line_a: add(a, offset), line_b: add(b, offset), value: to - from };
}

/** Cotas que alguien agregó a mano (`dim.add`). */
function ownDims(doc: Doc): Measured[] {
  const dims: Measured[] = [];
  for (const id of sortedIds(doc.dimensions)) {
    const dimension = doc.dimensions[id];
    if (dimension === undefined) continue;
    let a: Point;
    let b: Point;
    try {
      a = resolveRef(doc, dimension.from_ref);
      b = resolveRef(doc, dimension.to_ref);
    } catch {
      continue;
    }
    const value = dist(a, b);
    if (value < EPS) continue;
    const offset = scale(leftNormal(unit(sub(b, a))), dimension.offset);
    dims.push({
      a,
      b,
      line_a: add(a, offset),
      line_b: add(b, offset),
      value: dimension.value_override ?? value,
    });
  }
  return dims;
}

function boundsOf(points: readonly Point[]): Drawing["bounds"] {
  if (points.length === 0) return { min_x: 0, min_y: 0, max_x: 1000, max_y: 1000 };
  return {
    min_x: Math.min(...points.map((p) => p.x)),
    min_y: Math.min(...points.map((p) => p.y)),
    max_x: Math.max(...points.map((p) => p.x)),
    max_y: Math.max(...points.map((p) => p.y)),
  };
}
