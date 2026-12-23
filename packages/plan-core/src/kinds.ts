import type { Equipment } from "@arquiagent/ops-schema";

/** Kinds that have a shape of their own. `unknown` is a plain box. */
export const EQUIPMENT_KINDS = [
  "range",
  "hood",
  "sink",
  "hand_sink",
  "refrigerator",
  "freezer",
  "counter",
  "refrigerated_counter",
  "combi_oven",
  "convection_oven",
  "fryer",
  "griddle",
  "grill",
  "dishwasher",
  "wall_shelf",
  "shelving",
  "display_case",
  "ice_machine",
  "mixer",
  "salamander",
  "bain_marie",
  "tray_trolley",
  "bin",
  "blast_chiller",
  "water_softener",
  "water_filter",
  "wire_wall_shelf",
  "wire_shelving",
  "unknown",
] as const;

export type EquipmentKind = (typeof EQUIPMENT_KINDS)[number];

/** Lower case, no accents, single spaces. */
export const plain = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[_\-\s]+/g, " ")
    .trim();

/** Palabras entre medio que siguen hablando de la repisa, y no de lo que tiene abajo o al lado. */
const GAP =
  "(?: (?!(?:sobre|encima|arriba|bajo|debajo|junto|al|para|la|el|en|entre|frente)\\b)\\w+){0,3}?";
/** "Repisa mural de alambre"; no "repisa sobre la rejilla", que es la del piso. */
const WIRE = `${GAP} (?:rejillas?|alambres?|varillas?|mallas?)\\b`;
/** De pie, con patas o al piso: es una estantería. */
const STANDING = `${GAP} (?:de pie|con patas|de piso)\\b`;
const SHELF = "\\brepisas?\\b";
const RACK = "\\b(?:estanter(?:ia|ias)|estantes?|racks?)\\b";

/**
 * In Spanish the thing comes first and its details later ("campana sobre cocina", "mesón con
 * lavafondos"), so the match that starts earliest wins. On a tie, the first rule wins: narrow
 * rules go before broad ones.
 */
const RULES: readonly (readonly [RegExp, EquipmentKind])[] = [
  [
    /\babatidor(es|as?)?\b|\bceldas? de abatimiento\b|\b(ultra ?)congelador(es)? (rapidos?|de choque)\b|\bcongelador(es)? (rapidos?|de choque)\b|\bultracongelador(es)?\b|\b(blast|shock) (chillers?|freezers?)\b/,
    "blast_chiller",
  ],
  [
    /\b(ablandador(es)?|descalcificador(es)?|suavizador(es)?)\b(?! (de )?carnes?\b)|\bwater softeners?\b/,
    "water_softener",
  ],
  [
    /\bfiltros? (de |para )?(el )?agua\b|\bpurificador(es)?( de)? agua\b|\bosmosis\b|\bwater filters?\b/,
    "water_filter",
  ],
  [
    new RegExp(
      `${RACK}${WIRE}|${SHELF}(?:${STANDING}${WIRE}|${WIRE}${STANDING})|\\bwire shelving\\b`,
    ),
    "wire_shelving",
  ],
  [new RegExp(`${SHELF}${STANDING}`), "shelving"],
  [new RegExp(`${SHELF}${WIRE}|\\bwire wall shel(?:f|ves)\\b`), "wire_wall_shelf"],
  [/\bhornos? (de )?microondas?\b|\bmicroondas?\b/, "unknown"],
  [/\bcamaras? (de |frigorific)/, "unknown"],
  [
    /\b(meson(es)?|mesas?|bases?|muebles?|bajo mesones?)\b.*\b(refrigerad|fri[ao]|congelad)/,
    "refrigerated_counter",
  ],
  [/\brefrigerated counter\b/, "refrigerated_counter"],
  [/\bcampanas?\b|\bextractor(es)?\b|\bhoods?\b/, "hood"],
  [/\bhornos? .*(combi|mixto)|\bcombi\b|\bcombi oven\b/, "combi_oven"],
  [/\bhornos?\b|\bovens?\b|\bconvection\b/, "convection_oven"],
  [/\blava ?(vajillas?|copas?|losas?)\b|\bdishwashers?\b/, "dishwasher"],
  [/\blava ?manos?\b|\bhand ?(sink|wash)\b/, "hand_sink"],
  [
    /\blava ?(fondos?|platos?|ollas?|deros?)\b|\bfregaderos?\b|\bpiletas?\b|\bsinks?\b|\bwash\b/,
    "sink",
  ],
  [/\bcongelador(es|as?)?\b|\bfreezers?\b/, "freezer"],
  [/\b(vitrinas?|exhibidor(es)?)\b|\bdisplay\b/, "display_case"],
  [
    /\brefrigerador(es|as?)?\b|\brefri\b|\bheladeras?\b|\b(visi)?coolers?\b|\bconservadoras?\b|\bcold\b|\bfridges?\b|\brefrigerators?\b/,
    "refrigerator",
  ],
  [/\bfreidoras?\b|\bfryers?\b/, "fryer"],
  [/\bplanchas?\b|\bchurrasqueras?\b|\bgriddles?\b/, "griddle"],
  [/\bparrillas?\b|\bgrills?\b/, "grill"],
  [/\bsalamandras?\b|\bgratinador(es|as?)?\b|\bsalamanders?\b/, "salamander"],
  [/\bbanos? ?maria\b|\bbain ?marie\b/, "bain_marie"],
  [/\b(maquinas?|fabricador(es|as?)?) (de )?hielos?\b|\bhieleras?\b|\bice\b/, "ice_machine"],
  [/\b(amasadora|batidora|mezcladora|revolvedora)s?\b|\bmixers?\b/, "mixer"],
  [/\bcarr(o|ito)s?\b|\b(porta)?bandejeros?\b|\btroll(ey|eys|y)\b/, "tray_trolley"],
  [/\bbasureros?\b|\bbasuras?\b|\btachos?\b|\bbins?\b|\btrash\b/, "bin"],
  [/\brepisas?\b|\bwall shel(f|ves)\b/, "wall_shelf"],
  [/\bestanter(ia|ias)\b|\bestantes?\b|\bracks?\b|\bshel(f|ves|ving)\b/, "shelving"],
  [/\bcocinas?\b|\banafes?\b|\bencimeras?\b|\branges?\b|\bstoves?\b/, "range"],
  [/\bmeson(es)?\b|\bmesas?\b|\bcounters?\b|\bworktops?\b/, "counter"],
];

function match(text: string | undefined): EquipmentKind {
  if (text === undefined) return "unknown";
  const words = plain(text);
  let best: { at: number; kind: EquipmentKind } | undefined;
  for (const [rule, kind] of RULES) {
    const at = words.search(rule);
    if (at >= 0 && (best === undefined || at < best.at)) best = { at, kind };
  }
  return best?.kind ?? "unknown";
}

/**
 * What the piece is, from its Spanish label first (it is what the architect wrote) and then from
 * its category. Never guesses: no known word gives `unknown`.
 */
export function classifyEquipment(eq: Pick<Equipment, "label" | "category">): EquipmentKind {
  const byLabel = match(eq.label);
  return byLabel === "unknown" ? match(eq.category) : byLabel;
}

const NUMBERS: Readonly<Record<string, number>> = {
  un: 1,
  una: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
};

export const BURNER_WORDS = "quemador|plato|hornalla|fuego";
export const BOWL_WORDS = "taza|poza|cubeta|cuba|bacha|seno|canastillo|canasto";
export const DOOR_WORDS = "puerta|pta";

/** "6 quemadores", "dos tazas", "taza doble": the number, or undefined when it is not said. */
export function countInLabel(label: string, words: string): number | undefined {
  const text = plain(label);
  // `words` is one of the constants above, never outside text.
  // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp
  const found = new RegExp(
    `\\b(\\d{1,3}|${Object.keys(NUMBERS).join("|")}) ?(?:${words})(?:s|es)?\\b`,
  ).exec(text)?.[1];
  if (found !== undefined) return NUMBERS[found] ?? Math.max(1, Number(found));
  if (words === BOWL_WORDS && /\bdobles?\b/.test(text)) return 2;
  if (words === BOWL_WORDS && /\btriples?\b/.test(text)) return 3;
  return undefined;
}
