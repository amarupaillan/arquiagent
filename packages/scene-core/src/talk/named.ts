import type { PlanDoc } from "@arquiagent/plan-contract";

import { rankMaterials } from "../materials.ts";

/** Things of the plan with a body of their own. "Un mesón de acero" is a new piece, not a finish. */
export const THING =
  /\b(meson(?:es)?|campanas?|muros?|tabiques?|pared|puertas?|ventanas?|cenefas?|pilar(?:es)?|columnas?|ductos?|vigas?|refrigerador(?:es)?|congelador(?:es)?|freezer|hornos?|lavaplatos|lavafondos|lavamanos|lavavajillas|freidoras?|planchas?|anafes?|mesas?|repisas?|estantes?|muebles?|equipos?|vitrinas?|maquinas?|fogon(?:es)?)\b/;

/** Pieces that a phrase names, and how it names them. */
export interface Named {
  readonly found: readonly { readonly id: string; readonly name: string }[];
  /** "Los mesones": all of them. */
  readonly plural: boolean;
  /** "La campana y el refrigerador": more than one kind. */
  readonly several: boolean;
}

const ARTICLE = "(?:(?:el|la|los|las|un|una|unos|unas|este|esta|ese|esa)\\s+)?";
/** What only says where, or like what: none of that is the piece that takes the finish. */
const BESIDE = new RegExp(
  [
    "\\b(?:como|igual|mismo|misma|hasta|entre|donde|al\\s+lado|junto|cerca|frente|detras|tras|atras|encima|debajo|arriba|abajo|sobre|bajo)\\b[^,;.]*",
    `\\b(?:con|de)\\s+(?:un[ao]?s?\\s+)?planchas?\\b`,
    `\\bcon\\s+${ARTICLE}${THING.source}`,
    "\\b(?:en|de|para)\\s+la\\s+cocina\\b(?=\\s*(?:$|[,;.]))",
  ].join("|"),
  "g",
);
/** "La puerta del refrigerador" is the refrigerator; "el mesón del lavaplatos" is the counter. */
const DOOR_OF = new RegExp(`\\bpuertas?\\s+del?\\s+${ARTICLE}(?=${THING.source})`, "g");
const PART_OF = new RegExp(`(${THING.source})\\s+del?\\s+${ARTICLE}${THING.source}`, "g");
/** Words for whatever is touched. */
const ANY = new Set(["mueble", "equipo", "maquina", "tabique"]);

const plainOf = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .toLowerCase();
/** One form for singular and plural. "Lavaplatos" loses its s on both sides. */
const stem = (word: string): string => word.replace(/(?<=[lnr])es$|s$/, "");
const isPlural = (word: string): boolean => stem(word) !== word && !/^lava/.test(word);

const TYPES = {
  door: ["puerta"],
  window: ["ventana"],
  pass: [],
  column: ["pilar", "columna"],
  beam: ["viga"],
  duct: ["ducto"],
  counter: ["meson"],
  plinth: ["zocalo"],
} as const;
const TYPE_NAMES = {
  door: "la puerta",
  window: "la ventana",
  pass: "el paso",
  column: "el pilar",
  beam: "la viga",
  duct: "el ducto",
  counter: "el mesón",
  plinth: "el zócalo",
} as const;

/** The word that says what it is: the first that is not an article nor a finish. */
function headOf(label: string): string | undefined {
  const words = plainOf(label).match(/[a-z]+/g) ?? [];
  return words
    .filter((w) => w.length > 2 && !/^(los|las|una|uno)$/.test(w))
    .find((w) => THING.test(w) || (rankMaterials(w)[0]?.score ?? 0) < 3);
}

interface Known {
  readonly id: string;
  readonly name: string;
  readonly words: readonly string[];
}

function knownPieces(plan: PlanDoc): Known[] {
  const stays = (piece: { state?: string | undefined }): boolean => piece.state !== "demolish";
  const labelled = (label: string): string[] => {
    const head = headOf(label);
    return head === undefined ? [] : [stem(head)];
  };
  return [
    ...Object.values(plan.equipment)
      .filter(stays)
      .map(({ id, label }) => ({ id, name: `«${label}»`, words: labelled(label) })),
    ...Object.values(plan.elements)
      .filter(stays)
      .map(({ id, label, type }) => ({
        id,
        name: label ? `«${label}»` : TYPE_NAMES[type],
        words: [...TYPES[type], ...labelled(label ?? "")],
      })),
    ...Object.values(plan.openings)
      .filter(stays)
      .map(({ id, type }) => ({ id, name: TYPE_NAMES[type], words: TYPES[type] })),
    ...Object.values(plan.soffits)
      .filter(stays)
      .map(({ id }) => ({ id, name: "la cenefa", words: ["cenefa"] })),
  ];
}

/**
 * The pieces a phrase is about: "el refrigerador es gris". `undefined` when it names none, and then
 * it is about what was touched. `found` is empty when the plan has nothing by that name.
 */
export function piecesNamed(plain: string, plan: PlanDoc): Named | undefined {
  const known = knownPieces(plan);
  const names = new Set(known.flatMap((k) => k.words));
  const text = plain.replace(BESIDE, " ").replace(DOOR_OF, " ").replace(PART_OF, "$1");
  const said = (text.match(/[a-z]+/g) ?? []).filter(
    (w) => (THING.test(w) || names.has(stem(w))) && !ANY.has(stem(w)),
  );
  if (said.length === 0) return undefined;
  const kinds = new Set(said.map(stem));
  return {
    found: known.filter((k) => k.words.some((w) => kinds.has(w))),
    plural: said.some(isPlural),
    several: kinds.size > 1,
  };
}
