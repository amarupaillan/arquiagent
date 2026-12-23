import type { Command, Direction, Hit, PlanDoc, View } from "@arquiagent/plan-contract";
import { LIMITS } from "@arquiagent/ops-schema";
import { ceilingHeightAt, type Doc, interiorRooms, pointInPolygon } from "@arquiagent/plan-core";

import { tellsPast, wonders } from "./phrase.ts";
import { nameTokens, nearestPoint, onScreen, type Piece, piecesOf, type Point } from "./pieces.ts";
import { type LengthUnit, plain, type Quantity, tokenize, toMm } from "./quantities.ts";
import { typicalSize } from "./sizes.ts";
import type { Selected } from "./types.ts";
import { along, wallOn } from "./which.ts";

type AddWall = Extract<Command, { verb: "add_wall" }>;

/**
 * "Agrega un muro a 1,50 del de la derecha", sin IA. Se sacan de la frase las partes que se entienden;
 * si no queda nada sin leer, está clara. Si falta por dónde va, trae las respuestas posibles.
 */
export type NewWall =
  | { kind: "clear"; command: AddWall }
  /** `sure`: se entendieron todas las palabras; solo falta el lugar. */
  | { kind: "ask"; text: string; commands: AddWall[]; sure: boolean };

export interface NewWallInput {
  said: string;
  doc: PlanDoc;
  view: View;
  selected: readonly Selected[];
  hit?: Hit | undefined;
  taught?: LengthUnit | null | undefined;
}

const WALL = "(?:muro|muros|murito|pared|muralla|tabique)";
const ASKS = new RegExp(
  "\\b(?:agreg|anad|pon|pong|constru|levant|hag|haz|hac|cre|dibuj|sum|coloc|coloqu|quier|quisier|necesit|falta)[a-z]*" +
    `(?: (?:me|nos|ahi|aca|aqui|ahora|tambien|que haya|poner|agregar|hacer|dibujar|construir))* (?:un|una|otro|otra)(?: nuevo| nueva)? ${WALL}\\b`,
);
const DIVIDES = new RegExp(
  `\\b(?:divid|separ)[a-z]*\\b.*\\b(?:en dos|por la mitad|al medio|con (?:un|una|otro|otra) ${WALL})\\b`,
);
const REFUSES = /\b(?:no|sin|ni|nunca|tampoco|jamas)\b|\bpor que\b|\bcomo (?:pongo|agrego|hago)\b/;

/** "Agregué un muro" cuenta algo; sin la tilde lo pide. */
const TOLD =
  /(?:agregu|dibuj|levant|coloqu|cre|sum)é(?!\p{L})|(?:agreg|dibuj|levant|coloc|cre|sum|constru[iy]|añad)[ióí]+(?!\p{L})|\b(?:puse|puso|hice|hizo)\b/u;

/** ¿Pide un muro que no está? */
export function asksWall(said: string): boolean {
  const text = textOf(said).text.replace(/#\d+/g, "#");
  return (
    (ASKS.test(text) || DIVIDES.test(text)) &&
    !REFUSES.test(text) &&
    !tellsPast(said) &&
    !TOLD.test(said.normalize("NFC").toLowerCase()) &&
    !wonders(said)
  );
}

/** La frase en minúsculas y sin tildes, con cada medida cambiada por "#0", "#1"… */
export function textOf(said: string): { text: string; quantities: Quantity[] } {
  const quantities: Quantity[] = [];
  const words: string[] = [];
  for (const token of tokenize(said)) {
    if (token.kind === "word") words.push(token.text);
    // "En dos" son dos partes, no dos metros.
    else if (token.value === 2 && token.unit === null && words.at(-1) === "en") words.push("dos");
    else words.push(`#${quantities.push(token) - 1}`);
  }
  return { text: words.join(" "), quantities };
}

export function newWall(input: NewWallInput): NewWall | null {
  if (!asksWall(input.said)) return null;
  const { doc, view, hit } = input;
  const { text, quantities } = textOf(input.said);
  // "A 2 metros del de la izquierda" también habla de un muro.
  let rest = ` ${text} `.replace(
    / del? de (?=(?:la |el )?(?:derech|izquierd|arriba|abajo|fondo))/,
    " del muro de ",
  );
  /** Saca una parte de la frase. `part` siempre está escrita en este archivo; nunca viene de afuera. */
  const take = (part: string): RegExpExecArray | null => {
    // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp
    const found = new RegExp(`(?<= )(?:${part})(?= )`).exec(rest);
    if (found) rest = `${rest.slice(0, found.index)}~${rest.slice(found.index + found[0].length)}`;
    return found;
  };
  let clear = true;
  const size = (at: string | undefined, dimension: "thickness" | null): number | undefined => {
    const quantity = quantities[Number(at)];
    const typical = dimension === null ? null : typicalSize("wall", dimension);
    const mm = quantity && toMm(quantity, { typical, taught: input.taught ?? null });
    if (mm && mm > 0) return mm;
    clear = false;
    return undefined;
  };

  // ---------- Medidas ----------
  const thick = take(`(?:de |con )?#(\\d+) (?:de )?(?:espesor|grosor|ancho|grueso)`);
  let thickness = thick ? size(thick[1], "thickness") : undefined;
  const long = take(`(?:de |con )?(?:un )?(?:largo de #(\\d+)|#(\\d+) (?:de )?largo)`);
  let length = long ? size(long[1] ?? long[2], null) : undefined;
  const bare = new RegExp(`(?<= )(${WALL}(?: nuevo| nueva)?) (?:de|con) #(\\d+)(?= )`).exec(rest);
  if (bare) {
    const mm = size(bare[2], null);
    // "Un muro de 15" habla de su espesor; "de 2 metros", de su largo.
    if (mm !== undefined && mm <= 300) thickness ??= mm;
    else if (mm !== undefined) length ??= mm;
    rest = rest.replace(bare[0], bare[1] as string);
  }

  // ---------- Dirección ----------
  let run: AddWall["run"];
  if (
    take(
      "(?:en |de forma )?horizontal|de lado a lado|de izquierda a derecha|de derecha a izquierda|a lo ancho",
    )
  )
    run = "across";
  else if (
    take(
      "(?:en |de forma )?vertical|(?:hacia|hasta) (?:el fondo|atras)|de arriba (?:a|hacia|hasta) abajo|de abajo (?:a|hacia|hasta) arriba|de adelante (?:a|hacia|hasta) atras",
    )
  )
    run = "away";

  // ---------- Lugar ----------
  const spaces = piecesOf(doc).filter((piece) => piece.type === "space");
  let space: string | undefined;
  for (const piece of spaces) {
    const name = plain(piece.name).trim();
    if (name !== "" && take(`(?:(?:en|de|a) )?(?:el |la |del |al )?${escape(name)}`)) {
      space ??= piece.id;
    }
  }
  const walls = piecesOf(doc).filter((piece) => piece.type === "wall");
  const standing = space === undefined && !hit ? standingIn(doc, view) : null;
  // Con un solo recinto no hay nada que aclarar.
  if (spaces.length > 1) space ??= standing?.space;
  const from = standing?.from ?? middleOf(doc, space, hit);
  const side =
    "(?: (?:de |del |a )?(?:la |lado )?(derecha|izquierda|arriba|abajo|fondo|enfrente|derecho|izquierdo))?";
  const wallName = `(?:(?:el|la|este|esta|ese|esa) )?(?:(?:mismo|misma) )?(?:${WALL})?${side}`;
  const beside = take(`(?:paralel[oa] )?(?:y )?a #(\\d+) (?:de|del|desde) ${wallName}`);
  const parallel = beside ? null : take(`paralel[oa] a(?:l)? ${wallName},? a #(\\d+)`);
  const places: Array<AddWall["at"]> = [];
  if (beside || parallel) {
    const [gapAt, word] = beside ? [beside[1], beside[2]] : [parallel?.[2], parallel?.[1]];
    const gap = size(gapAt, null);
    const wall = wallsSaid(word, from, walls, input);
    if (gap !== undefined) {
      for (const { id } of wall) {
        places.push({
          kind: "beside",
          wall_id: id,
          gap,
          ...(space === undefined ? {} : { space_id: space }),
        });
      }
    }
  } else if (
    take(
      "(?:por )?(?:aca|aqui|ahi|alli|alla)|(?:en|por) (?:este|ese) (?:punto|lugar|lado)|donde toque",
    )
  ) {
    if (hit) places.push({ kind: "point", at: { x: hit.point.x, y: hit.point.y } });
  } else if (
    take(
      "(?:justo )?(?:al|en el|por el) (?:medio|centro)|(?:justo )?(?:por|en|a) la mitad|en dos(?: partes(?: iguales)?)?|en medio",
    )
  ) {
    places.push({ kind: "middle", ...(space === undefined ? {} : { space_id: space }) });
  } else if (hit && isFloor(hit, doc)) {
    // Tocó el piso y pidió un muro: es por ahí.
    places.push({ kind: "point", at: { x: hit.point.x, y: hit.point.y } });
  }

  const put = (at: AddWall["at"], way = run): AddWall => ({
    verb: "add_wall",
    at,
    ...(way === undefined ? {} : { run: way }),
    ...(length === undefined ? {} : { length }),
    ...(thickness === undefined ? {} : { thickness }),
  });
  const { min, max } = LIMITS.wallThicknessMm;
  if (thickness !== undefined && (thickness < min || thickness > max)) clear = false;
  const sure = clear && leftOver(rest) === "";
  const [place, another] = places;
  if (place && !another && sure) return { kind: "clear", command: put(place) };
  if (places.length > 1) {
    return {
      kind: "ask",
      text: "¿Desde cuál muro mido?",
      commands: places.map((at) => put(at)),
      sure,
    };
  }
  if (place) return { kind: "ask", text: "¿El muro va así?", commands: [put(place)], sure: false };
  const middle = { kind: "middle", ...(space === undefined ? {} : { space_id: space }) } as const;
  return {
    kind: "ask",
    text:
      view.kind === "scene"
        ? "¿Por dónde va el muro? Elija, o toque el piso donde va y pídalo de nuevo."
        : "¿Por dónde va el muro? Elija, o diga a qué distancia de cuál muro.",
    commands: run ? [put(middle)] : [put(middle, "across"), put(middle, "away")],
    sure,
  };
}

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** El piso no es una pieza: su id es el del recinto, o uno que no está en el plano. */
const isFloor = (hit: Hit, doc: PlanDoc): boolean =>
  Object.hasOwn(doc.spaces, hit.entity_id) ||
  !piecesOf(doc).some((piece) => piece.id === hit.entity_id);

/** Alto de un recinto cuando nadie ha dicho el de su cielo. */
const TALL_MM = 3000;

/** Dentro de la maqueta o del render, "la derecha" es la del recinto donde uno está parado. */
export function standingIn(
  doc: PlanDoc,
  view: View,
): { space: string | undefined; from: Piece } | null {
  if (view.kind !== "scene") return null;
  const { x, y, z } = view.camera.position;
  const room = interiorRooms(doc as unknown as Doc).find((item) =>
    pointInPolygon({ x, y }, item.polygon),
  );
  if (!room) return null;
  const space = Object.values(doc.spaces).find((item) => pointInPolygon(item.anchor, room.polygon));
  // Mirando desde arriba la cámara puede quedar sobre un recinto sin estar dentro.
  const floor = space?.floor_z ?? 0;
  const height = ceilingHeightAt(doc as unknown as Doc, { x, y }) ?? TALL_MM;
  if (z < floor || z > floor + height) return null;
  return { space: space?.id, from: { id: "", type: "note", name: "", at: { x, y } } };
}

/** Desde dónde se mira para saber cuál es "el muro de la derecha". */
function middleOf(doc: PlanDoc, space: string | undefined, hit: Hit | undefined): Piece {
  const anchor = space === undefined ? undefined : doc.spaces[space]?.anchor;
  const [only, another] = Object.values(doc.spaces);
  const points = Object.values(doc.walls).flatMap((wall) => [wall.a, wall.b]);
  const middle = (values: number[]): number => (Math.min(...values) + Math.max(...values)) / 2;
  const at: Point = anchor ??
    (hit ? { x: hit.point.x, y: hit.point.y } : undefined) ??
    (only && !another ? only.anchor : undefined) ?? {
      x: middle(points.map((p) => p.x)),
      y: middle(points.map((p) => p.y)),
    };
  return { id: "", type: "note", name: "", at };
}

const SIDES: Readonly<Record<string, Direction>> = {
  derecha: "right",
  derecho: "right",
  izquierda: "left",
  izquierdo: "left",
  arriba: "up",
  fondo: "up",
  enfrente: "up",
  abajo: "down",
};

/** Los muros a los que se puede referir. Sin lado: el elegido, o cualquiera de los que rodean. */
function wallsSaid(
  word: string | undefined,
  from: Piece,
  walls: readonly Piece[],
  { doc, view, selected }: NewWallInput,
): Piece[] {
  const facing = (side: Direction): Piece[] => {
    const wall = wallOn(side, from, walls, doc, view);
    return wall ? [wall] : aslant(side, from, walls, doc, view);
  };
  if (word !== undefined) return facing(SIDES[word] as Direction);
  const chosen = walls.filter((wall) => selected.some((item) => item.id === wall.id));
  if (chosen.length === 1) return chosen;
  const around = (["left", "right", "up", "down"] as const).flatMap(facing);
  return [...new Map(around.map((wall) => [wall.id, wall])).values()];
}

/**
 * Mirando la maqueta en diagonal ningún muro queda justo a la derecha. Vale el que está más hacia ese
 * lado; si hay dos parecidos, los dos, para preguntar.
 */
function aslant(
  side: Direction,
  from: Piece,
  walls: readonly Piece[],
  doc: PlanDoc,
  view: View,
): Piece[] {
  if (view.kind !== "scene") return [];
  const found = walls
    .flatMap((piece) => {
      const wall = doc.walls[piece.id];
      if (!wall || wall.kind === "demolish") return [];
      const near = nearestPoint(doc, piece, from.at);
      const inFront = [wall.a, wall.b].every(
        (end) => Math.hypot(end.x - near.x, end.y - near.y) > 1,
      );
      const to = onScreen(from.at, near, view);
      const far = Math.hypot(to.x, to.y);
      return inFront && far > 0
        ? [{ piece, far, toward: along(to, side) / far, turn: Math.atan2(to.y, to.x) }]
        : [];
    })
    .filter((item) => item.toward > 0.35)
    .sort((a, b) => a.far - b.far)
    // Detrás de un muro puede haber otro: vale el primero.
    .filter((item, i, all) => !all.slice(0, i).some((o) => Math.abs(o.turn - item.turn) < 0.05))
    .sort((a, b) => b.toward - a.toward);
  const best = found[0]?.toward ?? 0;
  return found.filter((item) => best - item.toward < 0.25).map((item) => item.piece);
}

const FILLER = new Set(
  (
    "un una otro otra nuevo nueva me nos por favor porfa porfavor ahora ya oye oiga mira tambien y que " +
    "puede puedes podria podrias quiero quisiera necesito el la lo de en con para a haya ahi"
  ).split(" "),
);
/** Lo que quedó sin leer. */
function leftOver(rest: string): string {
  return rest
    .split(/[ ~]+/)
    .filter(
      (word) =>
        word !== "" &&
        !/^[.,;:!¡?¿]$/.test(word) &&
        !FILLER.has(word) &&
        nameTokens(word)[0] !== "muro" &&
        !/^(?:agreg|anad|pon|pong|constru|levant|hag|haz|hac|cre|dibuj|sum|coloc|coloqu|divid|separ|falta)/.test(
          word,
        ),
    )
    .join(" ");
}
