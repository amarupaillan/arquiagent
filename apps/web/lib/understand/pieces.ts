import type { Direction, PlanDoc, View } from "@arquiagent/plan-contract";
import { nameOf, servicePlace } from "@arquiagent/plan-core";

import { plain } from "./quantities.ts";
import type { PieceType } from "./types.ts";

/** Lo mínimo que hay que saber de una pieza para hablar de ella: qué es, cómo se llama y dónde está. */
export interface Piece {
  id: string;
  type: PieceType;
  /** Nombre como lo diría él: "campana", "puerta", "muro". */
  name: string;
  at: Point;
  state?: "existing" | "new" | "demolish" | undefined;
}
export interface Point {
  x: number;
  y: number;
}

const OPENING_NAME = { door: "puerta", window: "ventana", pass: "paso" } as const;
const ELEMENT_NAME = {
  column: "pilar",
  beam: "viga",
  duct: "ducto",
  counter: "mesón de obra",
  plinth: "zócalo",
} as const;

const mean = (points: readonly Point[]): Point => {
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  return {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    y: (Math.min(...ys) + Math.max(...ys)) / 2,
  };
};

/** Todas las piezas de las que se puede hablar. */
export function piecesOf(doc: PlanDoc): Piece[] {
  const pieces: Piece[] = [];
  for (const wall of Object.values(doc.walls)) {
    pieces.push({
      id: wall.id,
      type: "wall",
      name: "muro",
      at: mean([wall.a, wall.b]),
      state: wall.kind,
    });
  }
  for (const opening of Object.values(doc.openings)) {
    const wall = doc.walls[opening.wall_id];
    if (!wall) continue;
    const length = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y) || 1;
    const part = (opening.offset + opening.width / 2) / length;
    pieces.push({
      id: opening.id,
      type: "opening",
      name: OPENING_NAME[opening.type],
      at: {
        x: wall.a.x + (wall.b.x - wall.a.x) * part,
        y: wall.a.y + (wall.b.y - wall.a.y) * part,
      },
      state: opening.state,
    });
  }
  for (const item of Object.values(doc.equipment)) {
    pieces.push({
      id: item.id,
      type: "equipment",
      name: item.label,
      at: item.position,
      state: item.state,
    });
  }
  for (const soffit of Object.values(doc.soffits)) {
    pieces.push({
      id: soffit.id,
      type: "soffit",
      name: "cenefa",
      at: mean(soffit.polygon),
      state: soffit.state,
    });
  }
  for (const element of Object.values(doc.elements)) {
    pieces.push({
      id: element.id,
      type: "element",
      name: element.label ?? ELEMENT_NAME[element.type],
      at: mean(element.path),
      state: element.state,
    });
  }
  for (const ceiling of Object.values(doc.ceilings)) {
    const space = ceiling.space_id ? doc.spaces[ceiling.space_id] : undefined;
    const at = ceiling.polygon ? mean(ceiling.polygon) : space?.anchor;
    if (at) pieces.push({ id: ceiling.id, type: "ceiling", name: "cielo", at });
  }
  for (const space of Object.values(doc.spaces)) {
    pieces.push({ id: space.id, type: "space", name: space.name, at: space.anchor });
  }
  for (const note of Object.values(doc.notes)) {
    pieces.push({ id: note.id, type: "note", name: "nota", at: note.position });
  }
  for (const point of Object.values(doc.services ?? {})) {
    const place = servicePlace(doc, point);
    if (!place) continue;
    const at = place.to ? mean([place.at, place.to]) : place.at;
    pieces.push({
      id: point.id,
      type: "service",
      name: bare(doc, point.id),
      at,
      state: point.state,
    });
  }
  for (const level of Object.values(doc.floor_levels ?? {})) {
    pieces.push({
      id: level.id,
      type: "level",
      name: bare(doc, level.id),
      at: mean(level.polygon),
    });
  }
  return pieces;
}

/** El nombre sin su artículo: "punto de gas", "rampa". */
const bare = (doc: PlanDoc, id: string): string =>
  nameOf(doc, id).replace(/^(?:el|la|los|las) /, "");

/** Punto del muro más cercano a otro punto: un muro largo está "al lado", no en su centro. */
export function nearestPoint(doc: PlanDoc, piece: Piece, from: Point): Point {
  const wall = piece.type === "wall" ? doc.walls[piece.id] : undefined;
  if (!wall) return piece.at;
  const dx = wall.b.x - wall.a.x;
  const dy = wall.b.y - wall.a.y;
  const square = dx * dx + dy * dy || 1;
  const part = Math.min(
    1,
    Math.max(0, ((from.x - wall.a.x) * dx + (from.y - wall.a.y) * dy) / square),
  );
  return { x: wall.a.x + dx * part, y: wall.a.y + dy * part };
}

/** Vector de `from` a `to` como se ve en la pantalla: x a la derecha, y hacia abajo. */
export function onScreen(from: Point, to: Point, view: View): Point {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (view.kind === "plan") {
    const angle = (view.rotation_deg * Math.PI) / 180;
    return {
      x: dx * Math.cos(angle) - dy * Math.sin(angle),
      y: dx * Math.sin(angle) + dy * Math.cos(angle),
    };
  }
  const { position, target } = view.camera;
  const ahead = { x: target.x - position.x, y: target.y - position.y };
  const length = Math.hypot(ahead.x, ahead.y) || 1;
  return {
    x: (dx * -ahead.y + dy * ahead.x) / length,
    y: -(dx * ahead.x + dy * ahead.y) / length,
  };
}

/** Hacia qué lado de la pantalla queda `to` visto desde `from`. */
export function screenSide(from: Point, to: Point, view: View): Direction {
  const { x, y } = onScreen(from, to, view);
  if (Math.abs(x) >= Math.abs(y)) return x >= 0 ? "right" : "left";
  return y >= 0 ? "down" : "up";
}

/** Un lado dentro de un nombre ("mesón de la derecha") no sirve para reconocerlo. */
const GENERIC = new Set(
  "de del la el los las con para y a en derecha derecho izquierda izquierdo arriba abajo".split(
    " ",
  ),
);
/** Otras maneras de nombrar lo mismo. */
const ALIASES: Readonly<Record<string, string>> = {
  muralla: "muro",
  pared: "muro",
  tabique: "muro",
  refri: "refrigerador",
  meson: "meson",
  mesa: "meson",
  columna: "pilar",
  puerte: "puerta",
};
/** "Pilarcito", "ventanita", "puertecita". Se aplica igual a los nombres del plano y a la frase. */
const DIMINUTIVE: ReadonlyArray<[RegExp, string]> = [
  [/(?<=[rne])cit[oa]$/, ""],
  [/(?<=[a-z]{3})it([oa])$/, "$1"],
];
const undiminished = (word: string): string => {
  for (const [ending, instead] of DIMINUTIVE) {
    if (ending.test(word)) return word.replace(ending, instead);
  }
  return word;
};

/** Palabras con contenido, en singular y sin tildes. */
export function nameTokens(text: string): string[] {
  return (plain(text).match(/[a-z]+/g) ?? [])
    .filter((word) => word.length > 2 && !GENERIC.has(word))
    .map((word) => (word.length > 4 ? word.replace(/es$|s$/, "") : word))
    .map(undiminished)
    .map((word) => (Object.hasOwn(ALIASES, word) ? (ALIASES[word] as string) : word));
}

/** Piezas que la frase nombra por su tipo o por su nombre. */
export function mentioned(pieces: readonly Piece[], said: string): Piece[] {
  const spoken = new Set(nameTokens(said));
  return pieces.filter((piece) => nameTokens(piece.name).some((word) => spoken.has(word)));
}
