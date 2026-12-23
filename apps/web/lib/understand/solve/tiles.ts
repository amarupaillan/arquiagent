import {
  type Material,
  materialOf,
  MATERIALS,
  type SceneAnswer,
  type SceneOp,
  type SceneOption,
} from "@arquiagent/scene-core";

import { plain } from "../quantities.ts";
import { aboutFinish, aboutFeeling } from "./small-talk.ts";

/**
 * "Gris claro, pero con palmetas de 20x20": pide un color y un formato a la vez, o cambia uno de los
 * dos en lo último que puso. Si esa combinación existe se pone; si no, se ofrecen las más parecidas y
 * cada una dice en qué se diferencia. Nunca se cambia el formato o el color sin decirlo.
 */
export interface TileTalk {
  /** La última terminación que puso, para "que sea de 20x20". */
  last: readonly SceneOp[] | null;
  /** Cómo entiende la maqueta una frase completa. */
  read: (said: string) => SceneAnswer | undefined;
}

const COLOURS = {
  blanco: /\b(?:blanc\w*)/,
  gris: /\b(?:gris\w*|grafito|plom\w*)/,
  beige: /\bbeige\b/,
  verde: /\bverdes?\b/,
  rojo: /\b(?:roj\w*|colorad\w*)/,
  negro: /\bnegr\w*/,
  azul: /\bazul(?:es)?\b/,
  celeste: /\bcelestes?\b/,
  amarillo: /\bamarill\w*/,
  café: /\b(?:cafe|marron)(?:es)?\b/,
  rosado: /\brosad\w*/,
  naranjo: /\bnaranj\w*/,
} as const;
type Colour = keyof typeof COLOURS;

const TILE = /\b(?:palmetas?|ceramicas?|azulejos?|baldosas?|porcelanatos?|gres|formatos?)\b/;
const SIZE = /\b(\d+(?:[.,]\d+)?)\s*(?:cm|mm)?\s*(?:x|×|por)\s*(\d+(?:[.,]\d+)?)\b/;
/** Con una pieza en la frase, la medida puede ser de ella. */
const THING =
  /\b(?:pilar|column|viga|duct|shaft|meson|mesa|isla|cocina|horno|campana|refri|lava|estante|repisa|mueble|equipo|puerta|ventan|vano)/;
/** Pide algo nuevo o mueve algo: es del plano, aunque nombre una cerámica. */
const PLAN_ORDER = /\b(?:agreg|anad|constru|levant|muev|mover|corr[aei]|borr|elimin|demol|bot[ae])/;
/**
 * Lo único que puede traer "que sea de 20x20" para que hable de lo último que se puso. Con cualquier
 * otra palabra ("un muro de 20x20") habla de otra cosa.
 */
const ONLY =
  /\b(?:(?:en|a|para) (?:el |la |los |las )?(?:muros?|pared(?:es)?|pisos?|suelo|cielos?)|al (?:muro|piso|cielo)|no|ok|ya|si|y|pero|mejor|ahora|que|sean?|fuera|el|la|los|las|lo|del?|a|por|en|con|mism[oa]s?|igual(?:es)?|formato|medida|tamano|quiero|prefiero|cambi[ae]l[aeo]s?|ponl[ao]s?|pongal[ao]s?|dej[ae]l[ao]s?|sino|cm|mm|colou?r|clar[oa]s?|oscur[oa]s?)\b/g;
/** "No de 30x60", "en vez de 30x60", "de 30x60 no": la medida que NO quiere. */
const SIZE_TEXT = String.raw`\d+(?:[.,]\d+)?\s*(?:cm|mm)?\s*(?:x|×|por)\s*\d+(?:[.,]\d+)?`;
const UNWANTED = new RegExp(
  String.raw`\b(?:no|en (?:vez|lugar) de)\s+(?:(?:de|la|las|el|los)\s+)*${SIZE_TEXT}|${SIZE_TEXT}\s+no\b`,
  "g",
);

/** La medida que pide. Con dos, la que viene después de "a", "por" o "sino". null: no está claro. */
function sizeSaid(text: string): readonly [string, string] | null {
  const all = [...text.replace(UNWANTED, " ").matchAll(new RegExp(SIZE.source, "g"))];
  const last = all.at(-1);
  if (!last) return null;
  const same = all.every((one) => one[1] === last[1] && one[2] === last[2]);
  const before = text.slice(0, text.lastIndexOf(last[0]));
  const changed = /\b(?:a|por|sino|mejor)\s+(?:(?:de|del|la|las|el|los|una|unas|un|formato)\s+)*$/;
  return same || changed.test(before) ? [last[1] as string, last[2] as string] : null;
}

/** No queda ninguna palabra que hable de otra cosa. */
function onlyTile(text: string): boolean {
  let rest = text.replace(UNWANTED, " ").replace(new RegExp(SIZE_TEXT, "g"), " ");
  for (const words of Object.values(COLOURS)) rest = rest.replace(new RegExp(words, "g"), " ");
  return !/[a-z]/.test(rest.replace(ONLY, " "));
}

interface Tile {
  material: Material;
  colour: Colour | null;
  size: readonly [number, number];
}

const coloursIn = (text: string): Colour[] =>
  (Object.keys(COLOURS) as Colour[]).filter((name) => COLOURS[name].test(text));
/** Palmetas de nuestro catálogo, con su formato en mm. */
const TILES: readonly Tile[] = Object.values(MATERIALS).flatMap((material): Tile[] => {
  const { tile_w: w, tile_h: h } = material.texture?.params ?? {};
  if (material.texture?.pattern !== "tile" || !(Number(w) > 0) || !(Number(h) > 0)) return [];
  const colour = coloursIn(plain(material.name))[0] ?? null;
  return [{ material, colour, size: [Number(w), Number(h)] }];
});

const mmOf = (number: string): number => {
  const value = Number(number.replace(",", "."));
  // "20x20" son centímetros; desde 150 ya son milímetros.
  return value >= 150 ? value : value * 10;
};
const sameSize = ([a, b]: Tile["size"], [c, d]: Tile["size"]): boolean =>
  (a === c && b === d) || (a === d && b === c);
const cm = (mm: number): string => String(mm / 10).replace(".", ",");
const sizeText = ([w, h]: Tile["size"]): string => `${cm(w)} × ${cm(h)}`;

/** Dónde: la superficie que nombró, o donde está la última. */
const SURFACES = [
  [/\b(?:pisos?|suelo)\b/, "el piso", "floor"],
  [/\b(?:cielos?|techo)\b/, "el cielo", "ceiling"],
  [/\b(?:muros?|pared(?:es)?)\b/, "los muros", "wall"],
] as const;

function tileTalk(said: string, { last, read }: TileTalk): SceneAnswer | null {
  const text = plain(said);
  const found = sizeSaid(text);
  if (!found) return null;
  const tiled = TILE.test(text);
  const before = lastSet(last);
  if (!tiled && (!before || !onlyTile(text))) return null;
  // "Un lavafondos con cerámica de 20x20 detrás" trae más de lo que aquí se sabe leer.
  if (
    THING.test(text) ||
    PLAN_ORDER.test(text) ||
    /\bhasta\b|\bno (?:quier|pong|me gust)/.test(text)
  )
    return null;
  const size: Tile["size"] = [mmOf(found[0]), mmOf(found[1])];

  const named = SURFACES.filter(([words]) => words.test(text));
  if (named.length > 1) return null;
  const [surface] = named;
  const targets = surface ? null : (before?.targets ?? null);
  const oldName = before ? (materialOf(before.material)?.name ?? "") : "";
  const colours = coloursIn(text);
  if (colours.length > 1) return null;
  const colour = colours[0] ?? coloursIn(plain(oldName))[0] ?? null;

  const place = surface?.[2] ?? (targets?.every((key) => key.endsWith(":floor")) ? "floor" : null);
  const fits = suited(place);
  const right = fits.filter((tile) => sameSize(tile.size, size));
  const exact = right.filter((tile) => colour === null || tile.colour === colour);
  /** Cómo queda esa palmeta en ese lugar. Sin saber dónde, una respuesta por cada superficie. */
  const put = (tile: Tile): SceneOption[] => {
    const { key, name } = tile.material;
    if (targets) {
      const ops = targets.map((target): SceneOp => ({
        op: "finish.set",
        target,
        finish: { ...before?.finishes[target], material: key },
      }));
      return [{ label: name, ops }];
    }
    const at = surface ? [surface] : SURFACES.filter(([, , kind]) => kind !== "ceiling");
    return at.flatMap(([, where]) => {
      const answer = read(`${name} en ${where}`);
      return answer?.kind === "ops"
        ? [{ label: surface ? name : `${name}, en ${where}`, ops: answer.ops }]
        : [];
    });
  };

  if (exact.length > 0) {
    const options = exact.flatMap(put);
    const [only, another] = options;
    if (!only) return null;
    if (!another) return { kind: "ops", ops: only.ops, said: `${only.label}.` };
    const text = exact.length === 1 ? "¿Dónde la pongo?" : "¿Cuál de estas?";
    return { kind: "question", text, options: options.slice(0, 4) };
  }

  const near = [
    ...fits
      .filter((tile) => colour !== null && tile.colour === colour)
      .map((tile) => ({ tile, note: `mismo color, de ${sizeText(tile.size)}` })),
    ...right.map((tile) => ({ tile, note: `mismo formato, color ${tile.colour ?? "distinto"}` })),
  ];
  const shown =
    near.length > 0
      ? near
      : [...fits]
          .sort((a, b) => far(a.size, size) - far(b.size, size))
          .map((tile) => ({ tile, note: `de ${sizeText(tile.size)}` }));
  const options = shown
    .slice(0, targets || surface ? 4 : 2)
    .flatMap(({ tile, note }) =>
      put(tile).map((option) => ({ ...option, label: `${option.label} (${note})` })),
    );
  if (options.length === 0) return null;
  const wanted = `${colour ? `palmetas de color ${colour}` : "palmetas"} de ${sizeText(size)}`;
  return {
    kind: "question",
    text: `No tengo ${wanted}. Lo más parecido:`,
    options: options.slice(0, 4),
  };
}

/** Las que se usan en esa superficie; si no hay, todas. */
function suited(place: string | null): readonly Tile[] {
  if (place === null) return TILES;
  const group = place === "floor" ? "floor" : "wall";
  const some = TILES.filter((tile) => tile.material.group === group);
  return place === "ceiling" || some.length === 0 ? TILES : some;
}

const far = (a: Tile["size"], b: Tile["size"]): number =>
  Math.abs(Math.max(...a) - Math.max(...b)) + Math.abs(Math.min(...a) - Math.min(...b));

function lastSet(ops: readonly SceneOp[] | null) {
  const sets = (ops ?? []).flatMap((op) => (op.op === "finish.set" ? [op] : []));
  const [first] = sets;
  // Dos terminaciones distintas a la vez: no se sabe de cuál habla.
  if (!first || sets.some((op) => op.finish.material !== first.finish.material)) return null;
  return {
    material: first.finish.material,
    targets: sets.map((op) => op.target),
    finishes: Object.fromEntries(sets.map((op) => [op.target, op.finish])),
  };
}

/**
 * La maqueta entendió qué terminación, pero no dónde: en vez de pedir que lo diga de nuevo, una
 * respuesta por cada superficie.
 */
function withPlaces(
  said: string,
  answer: SceneAnswer | undefined,
  read: TileTalk["read"],
): SceneAnswer | undefined {
  if (answer?.kind !== "question" || answer.options.length > 0) return answer;
  if (!answer.text.startsWith("¿Dónde la pongo?")) return answer;
  const options = ["los muros", "el piso", "el cielo"].flatMap((where): SceneOption[] => {
    const there = read(`${said} en ${where}`);
    if (there?.kind === "ops") return [{ label: `En ${where}`, ops: there.ops }];
    // Falta elegir cuál, además de dónde: primero dónde.
    return there?.kind === "question"
      ? there.options
          .slice(0, 1)
          .map((one) => ({ label: `${one.label}, en ${where}`, ops: one.ops }))
      : [];
  });
  return options.length === 0 ? answer : { ...answer, text: "¿Dónde la pongo?", options };
}

/** El color que nombró no lo tenemos: se ofrece lo parecido en vez de poner otro sin decirlo. */
function withColour(said: string, answer: SceneAnswer | undefined): SceneAnswer | undefined {
  const text = plain(said);
  const [colour, another] = coloursIn(text);
  if (!answer || !colour || another || /\bno\b/.test(text)) return answer;
  const options =
    answer.kind === "ops"
      ? [{ label: answer.said.replace(/\.$/, ""), ops: answer.ops }]
      : answer.options;
  const colours = options.map(({ ops }) => {
    const set = ops.find((op) => op.op === "finish.set");
    return set ? (coloursIn(plain(materialOf(set.finish.material)?.name ?? ""))[0] ?? null) : null;
  });
  if (options.length === 0 || colours.some((one) => one === null || one === colour)) return answer;
  return { kind: "question", text: `No tengo eso en color ${colour}. Lo más parecido:`, options };
}

/**
 * Una frase sobre terminaciones, en la maqueta: lo que ya se sabía leer, más seguir lo último que se
 * puso, ofrecer lo parecido cuando no existe y preguntar con opciones dónde va.
 */
export function talkFinish(said: string, talk: TileTalk): SceneAnswer | undefined {
  const tile = tileTalk(said, talk);
  if (tile) return tile;
  const answer = talk.read(said);
  // "Un basurero de 20x20": la medida no es de ninguna terminación que haya nombrado.
  if (sizeSaid(plain(said)) && !aboutFinish(said) && answer?.kind === "question") return undefined;
  // "Algo más claro" no nombra ningún material: se busca aparte. Si nombró uno, vale ese.
  if (aboutFeeling(said) && answer?.kind === "question" && answer.options.length === 0) {
    return undefined;
  }
  return withColour(said, withPlaces(said, answer, talk.read));
}
