import type { Command, PlanDoc, View } from "@arquiagent/plan-contract";

import { type Mention, readPhrase, tellsPast, wonders } from "./phrase.ts";
import { type Piece, piecesOf } from "./pieces.ts";
import { plain } from "./quantities.ts";
import type { Selected } from "./types.ts";
import { narrow } from "./which.ts";

type SetPart = Extract<Command, { verb: "set_part" }>;
type Part = SetPart["part"];

/**
 * "Sácale las patas", sin IA. Se lee por partes separadas por comas e "y"; si alguna no se entiende
 * entera, no contesta y la frase sigue su camino.
 */
export type Parts =
  | { kind: "clear"; commands: SetPart[] }
  /** Falta saber cuál pieza: una orden por cada una. */
  | { kind: "ask"; text: string; commands: SetPart[] };

export interface PartsInput {
  said: string;
  doc: PlanDoc;
  view: View;
  selected: readonly Selected[];
}

const NAMES: Readonly<Record<Part, string>> = {
  legs: "(?:patas|patitas)",
  shelf: "(?:repisas?|repisitas?|entrepanos?)(?: (?:de |por )?abajo| inferior(?:es)?)?",
  splashback: "(?:respaldos?|salpicader[oa]s?|antisalpicaduras?)",
};
const PARTS = Object.keys(NAMES) as Part[];
const ANY = `(?:${Object.values(NAMES).join("|")})`;

const OFF_VERB = "(?:sac|saqu|quit|elimin|borr)(?:a|e|as|es|ar|an|en)(?:le|les|selas|selo)?";
const ON_VERB =
  "(?:pon|pong|agreg|agregu|anad|sum|coloc|coloqu)(?:a|e|as|es|er|ar|an|en)?(?:le|les)?";
const ARTICLE = "(?:la|las|el|los|un|una|unos|unas|esa|esas|ese|esos)";
const LEAVE = "(?:dej|hag|haz|hac|qued|teng|cambi)[a-z]*";

const WALL_WORDS =
  "(?:en voladizo|volad[oa]|flotando|flotante|(?:colgad[oa]|colgando|afirmad[oa]|anclad[oa]|pegad[oa]|apoyad[oa]|fij[oa]) (?:al|del|en el|a la|de la|en la) (?:muro|pared|muralla))";
const BASE_WORDS =
  "(?:cerrad[oa] )?(?:hasta (?:el piso|abajo)|por abajo)|con (?:base|zocalo) cerrad[oa]";

/** Lo que se dice al partir y no pide nada. */
const OPENING =
  /^(?:(?:oye|oiga|mira|a ver|ya|ahora|y|tambien|por favor|porfa|quiero que|quisiera que|necesito que|puedes|podrias|cambi[ae]l[oa] (?:asi|de esta (?:manera|forma))|haz(?:lo|la) (?:asi|de esta (?:manera|forma))) )+/;
const NOTHING =
  /^(?:oye|oiga|mira|a ver|ya|por favor|porfa|gracias|cambi[ae]l[oa] (?:asi|de esta (?:manera|forma)))?$/;

const OFF = new RegExp(`^(?:le |les )?${OFF_VERB} (?:${ARTICLE} )?(${ANY})(?: (.+))?$`);
const ON = new RegExp(`^(?:le |les )?(${ON_VERB}) (?:${ARTICLE} )?(${ANY})(?: (.+))?$`);
const WITHOUT = new RegExp(
  `^(?:que )?(?:no )?(?:(?:${LEAVE}) )?(?:(.+?) )?(?:sin|no tenga|no lleve) (?:${ARTICLE} )?(${ANY})$`,
);
const HELD = new RegExp(`^(?:que )?(?:${LEAVE} )?(?:(.+?) )?(?:(${WALL_WORDS})|(${BASE_WORDS}))$`);
const CLOSE =
  /^(?:cierr|cerr)(?:a|e|ar)(?:l[oa])?(?: (.+?))? (?:hasta (?:el piso|abajo)|por abajo)$/;
/** "…y la repisa": sigue mandando el verbo de antes. */
const ALSO = new RegExp(`^(?:tambien )?(?:${ARTICLE} )?(${ANY})(?: (.+))?$`);

const NEGATED = /\b(?:no|ni|nunca|tampoco)\b/;
const ELSEWHERE = /\b(?:arriba|encima|sobre)\b/;

interface Wish {
  part: Part;
  on: boolean;
  hold?: NonNullable<SetPart["hold"]>;
  /** De qué pieza, con sus palabras. Vacío: la de antes o la elegida. */
  about: string;
}

const NAMED: Readonly<Record<Part, RegExp>> = {
  legs: new RegExp(`\\b${NAMES.legs}\\b`),
  shelf: new RegExp(`\\b${NAMES.shelf}\\b`),
  splashback: new RegExp(`\\b${NAMES.splashback}\\b`),
};
/** ¿Nombra una parte de un equipo? Para no confundir "saca las patas" con sacar el equipo. */
export const namesPart = (text: string): boolean => PARTS.some((part) => NAMED[part].test(text));
const OFF_WORDS = new RegExp(
  `\\b${OFF_VERB}\\b|\\bsin\\b|\\bno (?:tenga|lleve)\\b|\\b(?:cierr|cerr)|${WALL_WORDS}`,
);
const ON_WORDS = new RegExp(`\\b${ON_VERB}\\b|\\bcon (?:${ARTICLE} )?${ANY}`);
const HOLDS = new RegExp(`${WALL_WORDS}|${BASE_WORDS}`);

/** Con palabras que la IA puede usar para corregir. null: es lo que pidió. */
export function partProblem({ part, on }: SetPart, text: string): string | null {
  const held = part === "legs" && HOLDS.test(text);
  if (!NAMED[part].test(text) && !held) return `Él no habló de "${part}".`;
  const off = OFF_WORDS.test(text);
  const adds = ON_WORDS.test(text);
  if (on && off && !adds) return "Él pidió sacarla, no ponerla.";
  if (!on && adds && !off) return "Él pidió ponerla, no sacarla.";
  return on || off || held ? null : "Él no pidió sacar ni poner nada.";
}

export function readParts(input: PartsInput): Parts | null {
  const { said } = input;
  const text = plain(said).replace(/[.!¡]+/g, " ");
  if (tellsPast(said) || wonders(said) || /[?¿#\d]/.test(text)) return null;
  const pieces = text
    .split(/,|;|\by\b/)
    .map((item) => item.replace(/\s+/g, " ").trim())
    .map((item) =>
      `${item} `
        .replace(OPENING, "")
        .replace(/ (?:por favor|porfa) $/, "")
        .trim(),
    );
  const wishes: Wish[] = [];
  for (const piece of pieces) {
    if (NOTHING.test(piece)) continue;
    const wish = wishOf(piece, wishes.at(-1));
    if (wish === null) return null;
    const last = wishes.at(-1);
    // "…y déjalo colgado al muro" dice cómo queda sin patas: es la misma orden.
    const same = last && last.part === wish.part && last.on === wish.on;
    if (same && wish.hold) last.hold = wish.hold;
    else wishes.push(wish);
  }
  if (wishes.length === 0) return null;
  return choose(wishes, input);
}

function wishOf(text: string, before: Wish | undefined): Wish | null {
  const without = WITHOUT.exec(text);
  if (without) return wish(without[2], false, without[1]);
  if (NEGATED.test(text)) return null;
  const off = OFF.exec(text);
  if (off) return wish(off[1], false, off[2]);
  const on = ON.exec(text);
  if (on) {
    // "Pon una repisa al muro" es poner otra cosa: hay que decir a qué se le pone.
    const toIt =
      /les?$/.test(on[1] ?? "") || /^le /.test(text) || /^(?:al|a la) /.test(on[3] ?? "");
    return toIt && !ELSEWHERE.test(on[3] ?? "") ? wish(on[2], true, on[3]) : null;
  }
  const close = CLOSE.exec(text);
  if (close) return { part: "legs", on: false, hold: { kind: "base" }, about: close[1] ?? "" };
  const held = HELD.exec(text);
  if (held) {
    const hold = { kind: held[2] ? "wall" : "base" } as const;
    const known = before?.part === "legs" && !before.on;
    // "Por abajo" a secas no dice nada si no se venía hablando de las patas.
    if (hold.kind === "base" && !known && !/cerrad/.test(text)) return null;
    return { part: "legs", on: false, hold, about: held[1] ?? "" };
  }
  const also = before && ALSO.exec(text);
  return also ? wish(also[1], before.on, also[2]) : null;
}

function wish(name: string | undefined, on: boolean, about = ""): Wish | null {
  const part = PARTS.find((item) => NAMED[item].test(name ?? ""));
  return part === undefined ? null : { part, on, about };
}

function choose(wishes: readonly Wish[], input: PartsInput): Parts | null {
  let targets: Piece[] | null = null;
  const commands: SetPart[][] = [];
  for (const { about, ...change } of wishes) {
    if (about !== "" || targets === null) targets = targetsOf(about, input);
    if (targets.length === 0) return null;
    commands.push(targets.map(({ id }) => ({ verb: "set_part", id, ...change })));
  }
  if (commands.every((item) => item.length === 1)) {
    return { kind: "clear", commands: commands.flat() };
  }
  const [only, another] = commands;
  if (!only || another || only.length > 4) return null;
  return { kind: "ask", text: "¿Cuál de ellas?", commands: only };
}

/** Los equipos de los que habla "a la freidora", "a este" o nada: lo elegido. */
export function targetsOf(
  about: string,
  { doc, view, selected }: Pick<PartsInput, "doc" | "view" | "selected">,
): Piece[] {
  const equipment = (list: readonly Piece[]): Piece[] =>
    list.filter((piece) => piece.type === "equipment");
  if (/^(?:(?:a |de )?est[ea]|(?:a |de )?es[ea]|que tiene|al equipo|a la pieza)?$/.test(about)) {
    const [only, another] = selected;
    return another ? [] : equipment(piecesOf(doc).filter((piece) => piece.id === only?.id));
  }
  const name = about
    .replace(/^(?:al|del) /, "el ")
    .replace(/^(?:a|de) (?=(?:la|el|est[ea]|es[ea]) )/, "")
    .replace(/^est[ea] |^es[ea] /, "el ");
  // La frase más simple con esa pieza: así se lee su nombre igual que en las demás órdenes.
  const pieces = piecesOf(doc);
  const [clause, more] = readPhrase(`corre ${name}`, pieces).clauses;
  if (!clause || more || clause.extra.length > 0 || clause.unknownObject) return [];
  const [mention, another] = clause.mentions.filter((item: Mention) => item.role === "object");
  if (!mention || another || mention.plural || mention.any) return [];
  return equipment(narrow(mention, { doc, view, selected }));
}
