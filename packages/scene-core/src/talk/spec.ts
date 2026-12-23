import type { Finish } from "../scene.ts";
import { THING } from "./named.ts";

/** How tiles go, as said: any size and any joint, not a list. `rest` is the phrase without it. */
export interface Spec {
  readonly tile?: NonNullable<Finish["tile"]>;
  /** `step`: "más ancha", from the one that is there. */
  readonly joint?: { readonly mm?: number; readonly step?: "wider" | "finer" };
  readonly laying?: NonNullable<Finish["laying"]>;
  readonly rotation?: number;
  /** What was said right after "junta": "blanca", "gris oscura". Its colour, for who knows colours. */
  readonly jointSaid?: string;
  /** A measure too big for a tile or a joint: "5 x 4 metros" is the room, "60 cm" is a gap. */
  readonly odd?: string;
  readonly rest: string;
}

const TENS: Readonly<Record<string, number>> = {
  diez: 10,
  quince: 15,
  veinte: 20,
  veinticinco: 25,
  treinta: 30,
  cuarenta: 40,
  cincuenta: 50,
  sesenta: 60,
  setenta: 70,
  setentaicinco: 75,
  ochenta: 80,
  noventa: 90,
  cien: 100,
  uno: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
};
/** "Ciento veinte", "cuarenta y cinco": what the voice writes with letters. */
const SAID = `(?:ciento\\s+)?(?:${Object.keys(TENS).join("|")})(?:\\s+y\\s+(?:uno|dos|tres|cuatro|cinco))?`;
const NUMBER = `(?:\\d+(?:[.,]\\d+)?|${SAID})`;
const UNIT = "(?:mm|milimetros?|cms?|centimetros?|mts?|metros?|m)";
const SIZE = new RegExp(
  `(?:\\b(?:de|en|a|formato|tamano|medida)\\s+)*\\b(${NUMBER})\\s*(${UNIT})?\\s*(?:x|por|\\*)\\s*(${NUMBER})(?:\\s*(${UNIT}))?\\b`,
);
const SQUARE = new RegExp(
  `\\b(palmetas?|baldosas?|azulejos?|formato|tamano)\\s+(?:es\\s+|sea\\s+)?(?:de\\s+)?(${NUMBER})(?:\\s*(${UNIT}))?\\b(?!\\s*(?:x|por|de\\s+alt|alto|altura|metros?|${UNIT}\\b))`,
);
const JOINT = "(?:juntas?|fragues?|fraguas?|canterias?|separacion(?:es)?)";
const NO_JOINT = new RegExp(`\\b(?:sin\\s+${JOINT}|a\\s+hueso)\\b`);
const WITH_JOINT = new RegExp(
  `(?:\\b(?:y|con|la|las|el|una|de)\\s+)*\\b${JOINT}\\b(?:\\s+(?:sea|es|de|a))*(?:\\s+(${NUMBER})\\s*(${UNIT})?(?![\\dx]))?(?:\\s+((?:(?:un\\s+poco\\s+)?mas\\s+)?(?:fin[ao]s?|delgad[ao]s?|angost[ao]s?|anch[ao]s?|grues[ao]s?)))?((?:\\s+(?:de\\s+)?(?:color\\s+)?(?!y\\b|con\\b|en\\b|de\\b|hasta\\b)[a-z]+){0,2})(?:\\s+de\\s+(${NUMBER})\\s*(${UNIT})(?![\\dx]))?`,
);
/** "Una separación de 60 cm entre mesones": that is for the plan. */
const GAP = /\bseparacion(?:es)?\b/;
const TILED = /\b(?:palmetas?|baldosas?|azulejos?|ceramicas?|porcelanatos?|juntas?)\b/;
const MOST_JOINT_MM = 30;
const MOST_TILE_MM = 3600;
const FINER = /\b(?:fin|del|ang)/;
const BRICK =
  /\b(?:trabad[ao]s?|en\s+traba|traslapad[ao]s?|desfasad[ao]s?|cuatrapead[ao]s?|matajuntas?|(?:a|tipo|como)\s+ladrillo|a\s+media\s+palmeta)\b/;
const HERRINGBONE = /\b(?:en\s+)?(?:espina(?:\s+de)?\s+(?:pescado|pez)|espina|espiga)\b/;
const GRID = /\b(?:junta\s+(?:continua|recta)|a\s+junta\s+corrida|en\s+cuadricula|alinead[ao]s)\b/;
const DIAGONAL =
  /\b(?:en\s+|a\s+)?(?:diagonal|45\s*(?:grados|°)?(?!\s*(?:x|por|cm|mm)))(?=\s|[,.;]|$)/;

export function readSpec(plain: string): Spec {
  let rest = plain;
  const out: { -readonly [K in keyof Spec]?: Spec[K] } = {};
  /** Takes a piece out of the phrase, so that nobody reads it twice. */
  const take = (pattern: RegExp): RegExpExecArray | null => {
    const found = pattern.exec(rest);
    if (found !== null) {
      rest = `${rest.slice(0, found.index)} ${rest.slice(found.index + found[0].length)}`;
    }
    return found;
  };

  if (take(GRID)) out.laying = "grid";
  if (take(NO_JOINT)) out.joint = { mm: 0 };
  // "Junta de 3" before the size: its number is not a tile.
  const gap = GAP.test(rest) && THING.test(rest) && !TILED.test(rest);
  const joint = gap ? null : take(WITH_JOINT);
  if (joint !== null) {
    const [, before, unitBefore, width, colour = "", after, unitAfter] = joint;
    const [number, unit] = [before ?? after, unitBefore ?? unitAfter];
    const mm =
      number !== undefined
        ? valueOf(number) * (/^c/.test(unit ?? "") ? 10 : 1)
        : width === undefined
          ? undefined
          : FINER.test(width)
            ? 2
            : 6;
    if (mm !== undefined && mm > MOST_JOINT_MM) out.odd = joint[0].trim();
    else if (number === undefined && width !== undefined && /\bmas\b/.test(width)) {
      out.joint = { step: FINER.test(width) ? "finer" : "wider" };
    } else if (mm !== undefined) out.joint = { mm };
    const said = colour.trim();
    if (said !== "") out.jointSaid = said;
  }
  const size = take(SIZE);
  if (size !== null) {
    const [, w = "", unitW, h = "", unitH] = size;
    const [a, b] = [valueOf(w), valueOf(h)];
    const unit = unitH ?? unitW;
    const scale = scaleOf(unit, [a, b]);
    const tile = { w: round(a * scale), h: round(b * scale) };
    if (isTile(tile)) out.tile = tile;
    else out.odd = size[0].trim();
  } else {
    const square = SQUARE.exec(rest);
    if (square !== null) {
      const [whole, word = "", number = "", unit] = square;
      const side = round(valueOf(number) * scaleOf(unit, [valueOf(number)]));
      if (isTile({ w: side, h: side })) out.tile = { w: side, h: side };
      else out.odd = `${word} de ${number}`;
      rest = rest.replace(whole, word);
    }
  }
  if (take(HERRINGBONE)) out.laying = "herringbone";
  else if (take(BRICK)) out.laying = "brick";
  if (take(DIAGONAL)) out.rotation = 45;
  return { ...out, rest: rest.replace(/\s+/g, " ").trim() };
}

/** Boards and slabs are long, but nobody lays one of 5 x 4 metres, nor of 20 x 300. */
function isTile({ w, h }: { w: number; h: number }): boolean {
  const [short, long] = [Math.min(w, h), Math.max(w, h)];
  return short > 0 && long <= MOST_TILE_MM && long / short <= 12 && short < 1500;
}

function valueOf(said: string): number {
  if (/^\d/.test(said)) return Number(said.replace(",", "."));
  return said
    .split(/\s+/)
    .reduce((sum, word) => sum + (word === "ciento" ? 100 : (TENS[word] ?? 0)), 0);
}

/** A tile without a unit is in centimetres, unless only metres or millimetres make sense. */
function scaleOf(unit: string | undefined, values: readonly number[]): number {
  if (unit !== undefined) return /^(?:mm|mil)/.test(unit) ? 1 : /^c/.test(unit) ? 10 : 1000;
  if (values.every((v) => v >= 300)) return 1;
  if (values.every((v) => v <= 3) && values.some((v) => !Number.isInteger(v))) return 1000;
  return 10;
}
const round = (mm: number): number => Math.round(mm * 10) / 10;

export const saidMetres = (mm: number): string => `${(mm / 1000).toFixed(2).replace(".", ",")} m`;
