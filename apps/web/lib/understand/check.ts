import type { Command, PlanDoc, View } from "@arquiagent/plan-contract";
import { LIMITS } from "@arquiagent/ops-schema";

import { mentioned, type Piece, piecesOf, screenSide } from "./pieces.ts";
import { plain, type Quantity, readingsMm, tokenize, toMm } from "./quantities.ts";
import { saidDirections } from "./reply.ts";
import type { PieceType, Selected } from "./types.ts";

/**
 * Comprueba una orden de la IA contra el plano y contra la frase: que las piezas existan, que el
 * verbo tenga sentido en esa pieza y que ningún número, lado ni pieza sea inventado. Devuelve los
 * problemas con palabras que la IA puede usar para corregir. Sin problemas, lista vacía.
 */
export interface CheckInput {
  doc: PlanDoc;
  view: View;
  said: string;
  selected: readonly Selected[];
  /** Pieza tocada en 3D. */
  hitId?: string | undefined;
  /** Lo que él ya enseñó: un número o un lado también puede venir de ahí. */
  lessons: readonly string[];
}

const MOVABLE: readonly PieceType[] = ["wall", "opening", "equipment", "soffit", "element"];
const ALLOWED: Readonly<Record<Exclude<Command["verb"], "raw">, readonly PieceType[]>> = {
  move_by: MOVABLE,
  snap_to: MOVABLE,
  set_edge: ["soffit"],
  align: MOVABLE,
  rotate: ["equipment", "element", "soffit"],
  resize: MOVABLE,
  distribute: ["opening", "equipment", "element"],
  delete: [...MOVABLE, "ceiling", "space", "note"],
  set_state: [...MOVABLE, "ceiling"],
  replace: ["equipment"],
  set_ceiling: ["space"],
};

type Range = { readonly min: number; readonly max: number };
type Dimension = Extract<Command, { verb: "resize" }>["dimension"];
const SIZES: Partial<Record<PieceType, Partial<Record<Dimension, Range>>>> = {
  wall: {
    thickness: LIMITS.wallThicknessMm,
    height: LIMITS.wallHeightMm,
    length: { min: 1, max: 100_000 },
  },
  opening: {
    width: LIMITS.openingWidthMm,
    height: LIMITS.openingWidthMm,
    sill: LIMITS.openingSillHeadMm,
    head: LIMITS.openingSillHeadMm,
  },
  equipment: {
    width: LIMITS.equipmentSideMm,
    depth: LIMITS.equipmentSideMm,
    height: LIMITS.heightMm,
  },
  soffit: {
    drop: LIMITS.soffitDropMm,
    height: LIMITS.soffitDropMm,
    width: { min: 20, max: 50_000 },
    depth: { min: 20, max: 50_000 },
    length: { min: 20, max: 50_000 },
  },
  element: {
    width: LIMITS.sectionSideMm,
    depth: LIMITS.sectionSideMm,
    height: LIMITS.heightMm,
    length: { min: 1, max: 100_000 },
  },
};

export function problemsOf(command: Command, input: CheckInput): string[] {
  if (command.verb === "raw") return ["No uses operaciones directas."];
  const pieces = piecesOf(input.doc);
  const byId = new Map(pieces.map((piece) => [piece.id, piece]));
  const problems: string[] = [];

  for (const id of idsOf(command)) {
    if (!byId.has(id)) problems.push(`No existe ninguna pieza con id "${id}".`);
  }
  if (problems.length > 0) return problems;

  for (const id of actedOn(command)) {
    const piece = byId.get(id) as Piece;
    if (!ALLOWED[command.verb].includes(piece.type)) {
      problems.push(`"${command.verb}" no se puede usar en "${id}" (${piece.name}).`);
    }
    if (!pointedAt(piece, pieces, input)) {
      problems.push(
        `"${id}" (${piece.name}) no está seleccionada y él no la nombró: usa la seleccionada o pregunta.`,
      );
    }
  }
  if (new Set(actedOn(command)).size !== actedOn(command).length) {
    problems.push("Hay piezas repetidas.");
  }
  return [...problems, ...sense(command, byId), ...evidence(command, byId, input)];
}

/** Piezas que la orden cambia. */
export function actedOn(command: Command): string[] {
  switch (command.verb) {
    case "raw":
      return [];
    case "distribute":
      return command.ids;
    case "set_ceiling":
      return command.space_id === undefined ? [] : [command.space_id];
    default:
      return [command.id];
  }
}

/** Todos los ids que nombra la orden, también las referencias. */
export function idsOf(command: Command): string[] {
  const ids = [...actedOn(command)];
  if (command.verb === "align") ids.push(command.with_id);
  if (command.verb === "distribute" && command.along) ids.push(command.along);
  if (command.verb === "snap_to") {
    const { target } = command;
    if (target.kind === "wall") ids.push(target.wall_id);
    if (target.kind === "piece") ids.push(target.id);
    if (target.kind === "corner") {
      if (target.wall_a) ids.push(target.wall_a);
      if (target.wall_b) ids.push(target.wall_b);
    }
  }
  return ids;
}

function pointedAt(piece: Piece, pieces: readonly Piece[], input: CheckInput): boolean {
  return (
    input.hitId === piece.id ||
    input.selected.some((item) => item.id === piece.id) ||
    mentioned(pieces, input.said).some((item) => item.id === piece.id)
  );
}

/** Lo que no puede ser, diga lo que diga la frase. */
function sense(command: Command, byId: ReadonlyMap<string, Piece>): string[] {
  const typeOf = (id: string): PieceType | undefined => byId.get(id)?.type;
  switch (command.verb) {
    case "move_by":
      return command.mm > 0 ? [] : ["La distancia tiene que ser mayor que 0."];
    case "snap_to": {
      const { target } = command;
      const walls =
        target.kind === "wall"
          ? [target.wall_id]
          : target.kind === "corner"
            ? [target.wall_a, target.wall_b].filter((id) => id !== undefined)
            : [];
      const wrong = walls.filter((id) => typeOf(id) !== "wall");
      if (wrong.length > 0) return [`"${wrong.join(", ")}" no es un muro.`];
      if (target.kind === "corner" && walls.length === 1) {
        return ["Una esquina lleva dos muros, o ninguno si es la más cercana."];
      }
      if (target.kind === "corner" && walls.length === 2 && walls[0] === walls[1]) {
        return ["Una esquina lleva dos muros distintos."];
      }
      return target.kind === "piece" && target.id === command.id
        ? ["Una pieza no se puede arrimar a sí misma."]
        : [];
    }
    case "align":
      return command.id === command.with_id ? ["Una pieza no se puede alinear consigo misma."] : [];
    case "rotate":
      return command.by_deg === 0 ? ["El giro no puede ser 0."] : [];
    case "resize": {
      const type = typeOf(command.id);
      const range = type && SIZES[type]?.[command.dimension];
      if (!range) return [`"${command.dimension}" no es una medida de "${command.id}".`];
      return command.mm < range.min || command.mm > range.max
        ? [
            `${command.mm} mm no es posible en "${command.dimension}": va de ${range.min} a ${range.max}.`,
          ]
        : [];
    }
    case "set_ceiling": {
      const { min, max } = LIMITS.ceilingHeightMm;
      const heights = [command.h, ...(command.to ? [command.to.h] : [])];
      return heights.some((h) => h < min || h > max)
        ? [`La altura de un cielo va de ${min} a ${max} mm.`]
        : [];
    }
    default:
      return [];
  }
}

/** Lo que tiene que haber dicho él: medidas, ángulos y lados. */
function evidence(command: Command, byId: ReadonlyMap<string, Piece>, input: CheckInput): string[] {
  const problems: string[] = [];
  const said = plain(input.said);
  const spoken = quantitiesIn(input.said);
  const taught = input.lessons.flatMap(quantitiesIn);
  const taughtUnits = input.lessons.some((lesson) =>
    /milimetr|centimetr|metro/.test(plain(lesson)),
  );

  const lengths = (loose: boolean): number[] => [
    ...spoken.flatMap((quantity) =>
      taughtUnits ? readingsMm(quantity) : acceptedMm(quantity, loose),
    ),
    ...taught.flatMap(readingsMm),
  ];
  const isSaid = (mm: number, accepted: readonly number[]): boolean =>
    accepted.some((value) => Math.abs(value - mm) < 1);
  const needLength = (mm: number, accepted = lengths(false)): void => {
    if (isSaid(mm, accepted)) return;
    const unclear = spoken.some((quantity) => quantity.unit !== "deg" && toMm(quantity) === null);
    problems.push(
      unclear
        ? "La unidad del número no está clara: pregunta, con una opción por unidad."
        : accepted.length === 0
          ? `Él no dijo ninguna medida y pusiste ${mm} mm: pregunta cuánto.`
          : `${mm} mm no es lo que dijo. Lo que dijo son ${[...new Set(accepted)].join(", ")} mm.`,
    );
  };
  const needAngle = (degrees: number): void => {
    const angles = [...spoken, ...taught].map((quantity) => quantity.value);
    if (angles.includes(Math.abs(degrees))) return;
    if (/vuelta/.test(said) && degrees % 90 === 0) return;
    problems.push(`Él no dijo ${degrees} grados: pregunta cuánto, o quita el ángulo.`);
  };

  switch (command.verb) {
    case "move_by": {
      needLength(command.mm);
      const allowed = saidDirections(said);
      if (allowed.size === 0) {
        for (const lesson of input.lessons) {
          for (const direction of saidDirections(plain(lesson))) allowed.add(direction);
        }
      }
      for (const direction of towardMentioned(command.id, byId, input)) allowed.add(direction);
      if (!allowed.has(command.direction)) {
        problems.push(
          allowed.size === 0
            ? "Él no dijo hacia qué lado: pregunta."
            : `La dirección "${command.direction}" no es la que dijo.`,
        );
      }
      break;
    }
    case "snap_to":
      if (command.gap) needLength(command.gap);
      if (command.angle) needAngle(command.angle);
      break;
    case "set_edge":
      if (command.mm !== undefined) needLength(command.mm);
      break;
    case "rotate":
      needAngle(command.by_deg);
      break;
    case "resize": {
      const accepted = lengths(true);
      const now = currentSize(input.doc, command.id, command.dimension);
      if (now !== null) {
        accepted.push(...accepted.flatMap((value) => [now + value, now - value]));
        if (/\bdoble\b/.test(said)) accepted.push(now * 2);
        if (/\bmitad\b/.test(said)) accepted.push(now / 2);
      }
      needLength(command.mm, accepted);
      break;
    }
    case "set_ceiling":
      needLength(command.h);
      if (command.to) needLength(command.to.h);
      break;
    default:
      break;
  }
  return problems;
}

const quantitiesIn = (text: string): Quantity[] =>
  tokenize(text).filter((token) => token.kind === "quantity");

/**
 * Lecturas aceptadas de un número. Con `loose` también vale milímetros para un número de 100 a 300
 * sin unidad: en el tamaño de una pieza, "300" puede ser 30 cm o 3 m, y lo decide el contexto.
 */
function acceptedMm(quantity: Quantity, loose: boolean): number[] {
  const mm = toMm(quantity);
  if (mm === null) return [];
  return loose && quantity.unit === null && quantity.value >= 100 ? [mm, quantity.value] : [mm];
}

/** "Hacia el refrigerador": el lado sale de dónde está lo que nombró. */
function towardMentioned(
  id: string,
  byId: ReadonlyMap<string, Piece>,
  input: CheckInput,
): ReturnType<typeof screenSide>[] {
  const piece = byId.get(id);
  if (!piece) return [];
  const away = /\balej|\bsepar|\bdespeg/.test(plain(input.said));
  return mentioned([...byId.values()], input.said)
    .filter((other) => other.id !== id && other.type !== "wall")
    .map((other) =>
      away
        ? screenSide(other.at, piece.at, input.view)
        : screenSide(piece.at, other.at, input.view),
    );
}

/** Medida actual, para "20 más ancha" o "la mitad". null: no se sabe. */
export function currentSize(doc: PlanDoc, id: string, dimension: Dimension): number | null {
  const item = doc.equipment[id];
  if (item) {
    if (dimension === "width") return item.footprint.w;
    if (dimension === "depth") return item.footprint.d;
    return dimension === "height" ? (item.height ?? null) : null;
  }
  const opening = doc.openings[id];
  if (opening) {
    if (dimension === "width") return opening.width;
    if (dimension === "sill") return opening.sill ?? null;
    return dimension === "head" ? (opening.head ?? null) : null;
  }
  const wall = doc.walls[id];
  if (wall) {
    if (dimension === "thickness") return wall.thickness;
    if (dimension === "length") return Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y);
    return dimension === "height" ? (wall.height ?? null) : null;
  }
  const soffit = doc.soffits[id];
  return soffit && (dimension === "drop" || dimension === "height") ? soffit.drop : null;
}
