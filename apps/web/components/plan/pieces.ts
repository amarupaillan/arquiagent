import type { Command } from "@arquiagent/plan-contract";
import { type Doc, type Draft, type InteriorRoom, interiorRooms } from "@arquiagent/plan-core";

import { metres, squareMetres } from "./format";
import { areaOf, boxOf, inside, type Point } from "./geometry";

export type PieceKind = "equipment" | "element" | "opening" | "soffit" | "wall" | "space";

/** Una pieza del plano que se puede elegir, con la figura que ocupa. */
export interface Piece {
  id: string;
  kind: PieceKind;
  /** Una sola figura casi siempre; un ducto con quiebres tiene una por tramo. */
  shapes: Point[][];
  area: number;
  /** Va colgada sobre otras, como una campana. */
  overhead: boolean;
}

export type PieceState = "existing" | "new" | "demolish";
export type MeasureName = Extract<Command, { verb: "resize" }>["dimension"];

/** Una medida que se puede cambiar. */
export interface Measure {
  /** `ceiling`: la altura del cielo de un recinto, que se cambia con su propia orden. */
  name: MeasureName | "ceiling";
  label: string;
  /** null: nadie la ha dado todavía. */
  mm: number | null;
  assumed: boolean;
}

export interface PieceInfo {
  kind: PieceKind;
  /** Nombre como se le dice a la persona: "Refrigerador 2 puertas", "Muro". */
  name: string;
  /** Medidas principales, en una línea. */
  size: string;
  state: PieceState | null;
  measures: Measure[];
  assumed: boolean;
}

const OPENINGS = { door: "Puerta", window: "Ventana", pass: "Vano" } as const;
const ELEMENTS = {
  column: "Pilar",
  beam: "Viga",
  duct: "Ducto",
  counter: "Mesón de obra",
  plinth: "Zócalo",
} as const;

const own = <T>(record: Record<string, T>, id: string): T | undefined =>
  Object.hasOwn(record, id) ? record[id] : undefined;

/** Todo lo que se puede elegir. El orden es el de la lista que se recorre con el teclado. */
export function piecesOf(doc: Doc, drawing: Draft): Piece[] {
  const piece = (
    id: string,
    kind: PieceKind,
    shapes: Array<readonly Point[]>,
    overhead = false,
  ): Piece => ({
    id,
    kind,
    shapes: shapes.map((shape) => [...shape]),
    area: shapes.reduce((sum, shape) => sum + areaOf(shape), 0),
    overhead,
  });
  return [
    ...drawing.equipment.map((item) => piece(item.id, "equipment", [item.polygon], item.overhead)),
    ...elementShapes(doc).map(({ id, shapes }) => piece(id, "element", shapes)),
    ...drawing.openings.map((item) => piece(item.id, "opening", [item.gap])),
    ...drawing.soffits.map((item) => piece(item.id, "soffit", [item.polygon], true)),
    ...drawing.walls.map((item) => piece(item.id, "wall", [item.polygon])),
    ...Object.values(doc.spaces).flatMap((space) => {
      const room = drawing.rooms.find((item) => inside(space.anchor, item.polygon));
      return room ? [piece(space.id, "space", [room.polygon])] : [];
    }),
  ];
}

/** Pilares, vigas, ductos y mesones de obra vistos desde arriba. */
export function elementShapes(doc: Doc): Array<{ id: string; shapes: Point[][] }> {
  return Object.values(doc.elements).map(({ id, path, section }) => {
    const w = section.kind === "round" ? section.diameter : section.w;
    const d = section.kind === "round" ? section.diameter : section.d;
    const [first] = path;
    if (path.length === 1 && first) {
      if (section.kind === "round") return { id, shapes: [circle(first, w / 2)] };
      const [hw, hd] = [w / 2, d / 2];
      return {
        id,
        shapes: [
          [
            { x: first.x - hw, y: first.y - hd },
            { x: first.x + hw, y: first.y - hd },
            { x: first.x + hw, y: first.y + hd },
            { x: first.x - hw, y: first.y + hd },
          ],
        ],
      };
    }
    const shapes: Point[][] = [];
    path.slice(1).forEach((to, index) => {
      const from = path[index] as Point;
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      // Un tramo que solo sube no se ve desde arriba.
      if (length < 1) return;
      const n = {
        x: (-(to.y - from.y) / length) * (w / 2),
        y: ((to.x - from.x) / length) * (w / 2),
      };
      shapes.push([
        { x: from.x + n.x, y: from.y + n.y },
        { x: to.x + n.x, y: to.y + n.y },
        { x: to.x - n.x, y: to.y - n.y },
        { x: from.x - n.x, y: from.y - n.y },
      ]);
    });
    return { id, shapes: shapes.length > 0 ? shapes : [circle(first as Point, w / 2)] };
  });
}

function circle(center: Point, radius: number): Point[] {
  return Array.from({ length: 24 }, (_, index) => {
    const angle = (index * Math.PI) / 12;
    return { x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) };
  });
}

/**
 * Lo que sale de un plano entero se calcula una sola vez: cada pieza lo pregunta, y con cientos de
 * equipos repetirlo trababa la mesa. Los planos de la pantalla no se cambian por dentro (ver
 * `drawing.ts`).
 */
function perDoc<T>(make: (doc: Doc) => T): (doc: Doc) => T {
  const known = new WeakMap<Doc, T>();
  return (doc) => {
    let value = known.get(doc);
    if (value === undefined) known.set(doc, (value = make(doc)));
    return value;
  };
}

/** Los nombres de los datos supuestos, por el id de su pieza. */
const assumedNames = perDoc((doc) => {
  const byId = new Map<string, string[]>();
  for (const [name, fact] of Object.entries(doc.facts)) {
    if (fact.sure !== "assumed") continue;
    const dot = name.indexOf(".");
    const id = dot < 0 ? name : name.slice(0, dot);
    const names = byId.get(id);
    if (names) names.push(name);
    else byId.set(id, [name]);
  }
  return byId;
});

/** ¿Es un supuesto? Vale para el dato mismo, para el grupo que lo contiene o para una parte. */
export function isAssumed(doc: Doc, id: string, field: string): boolean {
  const key = `${id}.${field}`;
  return (assumedNames(doc).get(id) ?? []).some(
    (name) => name === key || name.startsWith(`${key}.`) || key.startsWith(`${name}.`),
  );
}

/** Ids de las piezas con algún dato supuesto. */
export function assumedIds(doc: Doc): Set<string> {
  return new Set(assumedNames(doc).keys());
}

const rooms = perDoc<InteriorRoom[]>(interiorRooms);

/** Largos libres de un muro: uno por cada recinto que lo ve. */
export function clearLengths(doc: Doc, wallId: string): number[] {
  return rooms(doc)
    .flatMap((room) => room.sides)
    .filter((side) => side.wall_ids.includes(wallId))
    .map((side) => side.length);
}

const by = (w: number, d: number): string => `${metres(w)} × ${metres(d)} m`;
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

const described = perDoc(() => new Map<string, PieceInfo | null>());

/** Nombre, medidas y estado de una pieza. null: ya no está en el plano. */
export function describePiece(doc: Doc, id: string): PieceInfo | null {
  const known = described(doc);
  let info = known.get(id);
  if (info === undefined) known.set(id, (info = readPiece(doc, id)));
  return info;
}

function readPiece(doc: Doc, id: string): PieceInfo | null {
  const measure = (
    name: Measure["name"],
    label: string,
    mm: number | undefined,
    field: string,
  ): Measure => ({ name, label, mm: mm ?? null, assumed: isAssumed(doc, id, field) });
  const info = (piece: Omit<PieceInfo, "assumed">): PieceInfo => ({
    ...piece,
    assumed: assumedNames(doc).has(id),
  });

  const equipment = own(doc.equipment, id);
  if (equipment) {
    const { w, d } = equipment.footprint;
    return info({
      kind: "equipment",
      name: capital(equipment.label),
      size: by(w, d),
      state: equipment.state ?? null,
      measures: [
        measure("width", "Ancho", w, "footprint.w"),
        measure("depth", "Fondo", d, "footprint.d"),
        measure("height", "Alto", equipment.height, "height"),
      ],
    });
  }
  const opening = own(doc.openings, id);
  if (opening) {
    return info({
      kind: "opening",
      name: OPENINGS[opening.type],
      size: `${metres(opening.width)} m de ancho`,
      state: opening.state ?? own(doc.walls, opening.wall_id)?.kind ?? null,
      measures: [
        measure("width", "Ancho", opening.width, "width"),
        ...(opening.type === "window"
          ? [measure("sill", "Del piso al vano", opening.sill, "sill")]
          : []),
        measure("head", "Alto hasta arriba", opening.head, "head"),
      ],
    });
  }
  const wall = own(doc.walls, id);
  if (wall) {
    const length = wallLength(doc, id);
    return info({
      kind: "wall",
      name: "Muro",
      size: `${metres(length)} m de largo`,
      state: wall.kind,
      measures: [
        measure("length", "Largo", length, "length"),
        measure("thickness", "Espesor", wall.thickness, "thickness"),
        measure("height", "Alto", wall.height, "height"),
      ],
    });
  }
  const soffit = own(doc.soffits, id);
  if (soffit) {
    const box = boxOf(soffit.polygon);
    return info({
      kind: "soffit",
      name: "Cenefa",
      size: by(box.x1 - box.x0, box.y1 - box.y0),
      state: soffit.state ?? null,
      measures: [
        measure("width", "Ancho", box.x1 - box.x0, "polygon"),
        measure("depth", "Fondo", box.y1 - box.y0, "polygon"),
        measure("drop", "Cuánto baja", soffit.drop, "drop"),
      ],
    });
  }
  const element = own(doc.elements, id);
  if (element) {
    const { section } = element;
    const round = section.kind === "round";
    const single = element.path.length === 1;
    return info({
      kind: "element",
      name: capital(element.label ?? ELEMENTS[element.type]),
      size: round ? `${metres(section.diameter)} m de diámetro` : by(section.w, section.d),
      state: element.state ?? null,
      measures: [
        measure(
          "width",
          round ? "Diámetro" : "Ancho",
          round ? section.diameter : section.w,
          "section",
        ),
        ...(round ? [] : [measure("depth", single ? "Fondo" : "Alto", section.d, "section")]),
        ...(single ? [measure("height", "Alto", element.height, "height")] : []),
      ],
    });
  }
  const space = own(doc.spaces, id);
  if (space) {
    const ceiling = Object.values(doc.ceilings).find((item) => item.space_id === id);
    const flat = ceiling?.shape.kind === "flat" ? ceiling.shape.h : undefined;
    const height = ceiling ? flat : doc.level.ceiling_h;
    return info({
      kind: "space",
      name: capital(space.name),
      size:
        height === undefined
          ? ceiling
            ? "cielo inclinado"
            : "Recinto"
          : `cielo a ${metres(height)} m`,
      state: null,
      // Uno inclinado no tiene una sola altura: sus dos puntas van en Propiedades.
      measures:
        ceiling && flat === undefined
          ? []
          : [measure("ceiling", "Alto del cielo", height, "ceiling_h")],
    });
  }
  return null;
}

/** Largo libre del muro, por dentro. Sin recinto cerrado, el del eje. */
export function wallLength(doc: Doc, id: string): number {
  const wall = own(doc.walls, id);
  if (!wall) return 0;
  const clear = clearLengths(doc, id);
  return clear.length > 0
    ? Math.max(...clear)
    : Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y);
}

export const STATE_NAMES: Record<PieceState, string> = {
  existing: "Existe",
  new: "Nuevo",
  demolish: "Se bota",
};

/** Lo que se lee en la etiqueta de un recinto. */
export const roomText = (name: string, area: number | undefined): string =>
  area === undefined ? name : `${name}, ${squareMetres(area)}`;
