import type { Command } from "@arquiagent/plan-contract";
import {
  clearLengthsOf,
  type Doc,
  type Drawing,
  type DrawingService,
  levelText,
  nameOf,
} from "@arquiagent/plan-core";

import { metres, squareMetres } from "./format";
import { areaOf, boxOf, inside, type Point } from "./geometry";

export type PieceKind =
  "equipment" | "element" | "opening" | "soffit" | "wall" | "space" | "service" | "level";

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

/** Está en el piso: se elige solo donde no hay nada encima, y ahí también hay un "acá". */
export const isFloor = (kind: PieceKind | undefined): boolean =>
  kind === "space" || kind === "level";

/** Lo que se toca de un punto: su círculo y, si es una canaleta, su contorno. */
const serviceShapes = ({ center, radius, run }: DrawingService): Point[][] => [
  circle(center, radius),
  ...(run ? [run] : []),
];

export type PieceState = "existing" | "new" | "demolish";
export type MeasureName = Extract<Command, { verb: "resize" }>["dimension"];

/** Una medida que se puede cambiar. */
export interface Measure {
  /**
   * `ceiling`: la altura del cielo de un recinto. `rise`: cuánto sube o baja un piso, sin signo. Las
   * dos se cambian con su propia orden (`measureCommand`).
   */
  name: MeasureName | "ceiling" | "rise";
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
export function piecesOf(doc: Doc, drawing: Drawing): Piece[] {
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
    ...(drawing.services ?? []).map((item) => piece(item.id, "service", serviceShapes(item))),
    ...(drawing.levels ?? [])
      // Un recinto entero a otra altura ya se elige como recinto.
      .filter((item) => !Object.hasOwn(doc.spaces, item.id))
      .map((item) => piece(item.id, "level", [item.polygon])),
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

/** ¿Es un supuesto? Vale para el dato mismo, para el grupo que lo contiene o para una parte. */
export function isAssumed(doc: Doc, id: string, field: string): boolean {
  const key = `${id}.${field}`;
  return Object.entries(doc.facts).some(
    ([name, fact]) =>
      fact.sure === "assumed" &&
      (name === key || name.startsWith(`${key}.`) || key.startsWith(`${name}.`)),
  );
}

/** Ids de las piezas con algún dato supuesto. */
export function assumedIds(doc: Doc): Set<string> {
  return new Set(
    Object.entries(doc.facts)
      .filter(([, fact]) => fact.sure === "assumed")
      .map(([name]) => name.slice(0, name.indexOf("."))),
  );
}

const by = (w: number, d: number): string => `${metres(w)} × ${metres(d)} m`;
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** Nombre, medidas y estado de una pieza. null: ya no está en el plano. */
export function describePiece(doc: Doc, id: string): PieceInfo | null {
  const measure = (
    name: Measure["name"],
    label: string,
    mm: number | undefined,
    field: string,
  ): Measure => ({ name, label, mm: mm ?? null, assumed: isAssumed(doc, id, field) });
  const info = (piece: Omit<PieceInfo, "assumed">): PieceInfo => ({
    ...piece,
    assumed: Object.keys(doc.facts).some(
      (key) => key.startsWith(`${id}.`) && doc.facts[key]?.sure === "assumed",
    ),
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
      measures: [
        ...(ceiling && flat === undefined
          ? []
          : [measure("ceiling", "Alto del cielo", height, "ceiling_h")]),
        ...(space.floor_z ? [measure(...riseOf(space.floor_z), "floor_z")] : []),
      ],
    });
  }
  const service = own(doc.services ?? {}, id);
  if (service) {
    const { host, run } = service;
    const where = { wall: "en el muro", floor: "en el piso", ceiling: "en el cielo" }[host.on];
    const wide =
      host.on !== "wall" && run ? Math.hypot(run.to.x - host.at.x, run.to.y - host.at.y) : 0;
    return info({
      kind: "service",
      name: capital(nameOf(doc, id).replace(/^(?:el|la|los|las) /, "")),
      size: run ? by(wide, run.width) : where,
      state: service.state ?? null,
      measures: run
        ? [measure("length", "Largo", wide, "run"), measure("width", "Ancho", run.width, "run")]
        : host.on === "wall"
          ? [measure("height", "Altura del piso", host.z, "host.z")]
          : [],
    });
  }
  const level = own(doc.floor_levels ?? {}, id);
  if (level) {
    const { shape } = level;
    return info({
      kind: "level",
      name: capital(nameOf(doc, id).replace(/^(?:el|la|los|las) /, "")),
      size: levelText({ shape }),
      state: null,
      measures:
        shape.kind === "fall"
          ? []
          : [
              measure(
                ...riseOf(shape.kind === "flat" ? shape.z : shape.to_z - shape.from_z),
                "shape",
              ),
            ],
    });
  }
  return null;
}

const riseOf = (mm: number): ["rise", string, number] => [
  "rise",
  mm < 0 ? "Cuánto baja" : "Cuánto sube",
  Math.abs(mm),
];

/** La orden que cambia una medida de una pieza. */
export function measureCommand(doc: Doc, id: string, name: Measure["name"], mm: number): Command {
  if (name === "ceiling") return { verb: "set_ceiling", space_id: id, h: mm };
  if (name !== "rise") return { verb: "resize", id, dimension: name, mm };
  const space = own(doc.spaces, id);
  if (space) return floorCommand(doc, id, (space.floor_z ?? 0) < 0 ? -mm : mm);
  const shape = own(doc.floor_levels ?? {}, id)?.shape;
  const now =
    !shape || shape.kind === "fall"
      ? 0
      : shape.kind === "flat"
        ? shape.z
        : shape.to_z - shape.from_z;
  return floorCommand(doc, id, now < 0 ? -mm : mm);
}

/** Deja un recinto o un desnivel `mm` más arriba (o abajo, negativo), con la forma que ya tiene. */
export function floorCommand(doc: Doc, id: string, mm: number): Command {
  const space = own(doc.spaces, id);
  const at = space
    ? ({ kind: "room", at: { x: space.anchor.x, y: space.anchor.y } } as const)
    : ({ kind: "level", id } as const);
  const shape = own(doc.floor_levels ?? {}, id)?.shape;
  if (shape?.kind === "ramp" && mm !== 0)
    return { verb: "set_floor", at, to: { kind: "ramp", mm } };
  if (shape?.kind === "steps" && mm !== 0) {
    return { verb: "set_floor", at, to: { kind: "steps", mm, count: shape.count } };
  }
  return { verb: "set_floor", at, to: { kind: "flat", mm } };
}

/** Largo libre del muro, por dentro. Sin recinto cerrado, el del eje. */
export function wallLength(doc: Doc, id: string): number {
  const wall = own(doc.walls, id);
  if (!wall) return 0;
  const clear = clearLengthsOf(doc, id);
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
