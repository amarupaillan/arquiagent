import { tellsPast } from "./phrase.ts";

/** Lo que se le puede pedir al render con palabras. */
export type RenderAsk =
  /** "Renderiza", "quiero ver el render". */
  | { kind: "open" }
  /** "Saca una foto". */
  | { kind: "photo" };

const bare = (said: string): string =>
  said
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9ñ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const PICTURE = "(?:foto|fotos|fotografia|imagen)";
const TAKES = new RegExp(
  "\\b(?:saca|saque|sacar|toma|tome|tomar|haz|haga|hace|hacer|genera|genere|generar|quiero|quisiera|necesito|da|de|crea|cree)" +
    `(?:me|le|nos|la|lo|sela|mela)*(?: (?:que|me|nos|le|sacar|tomar|hacer|ver|tener|una|un|la|otra|esta|buena|nueva|sacame|tomame))* ${PICTURE}\\b`,
);
const REAL =
  /\b(?:foto|imagen|vista)s? (?:\w+ )?(?:realista|hiperrealista|fotorrealista|final)s?\b/;
const RENDER = /\brender(?:s|iza\w*|ize\w*|ice\w*|ear?|eal[ao]|eam[eo]?|izad[ao])?\b/;
const LATER = /\bver (?:\w+ )?como (?:va a quedar|quedaria|quedara|se veria|se va a ver)\b/;
const REFUSES = /\b(?:no|sin|ni|nunca|tampoco|todavia no)\b/;
/** La foto del croquis, o una que se manda: no es una que haya que sacar. */
const PAPER = /\b(?:croquis|papel|cuaderno|hoja|mand\w*|envi\w*|adjunt\w*|sub[ioa]\w*)\b/;

/** Cambios del plano o de la maqueta: si vienen en la misma frase, manda el cambio. */
const CHANGES =
  /\b(?:agreg|anad|pon(?:ga|er|le)?\b|coloc|coloqu|muev|muev|mov|corr[eai]|borr|elimin|quit|bot[ae]|cambi|agrand|achic|alarg|acort|gir|rot|levant|constru|divid|separ|pint)/;

/** ¿Pide el render o una foto? null: es otra cosa. */
export function askRender(said: string): RenderAsk | null {
  const text = bare(said);
  if (REFUSES.test(text) || CHANGES.test(text) || tellsPast(said)) return null;
  if (PAPER.test(text)) return null;
  if (TAKES.test(text)) return { kind: "photo" };
  return RENDER.test(text) || REAL.test(text) || LATER.test(text) ? { kind: "open" } : null;
}

const PIECES =
  /\b(?:muro|muralla|pared|tabique|puert|ventan|vano|pasad|pasaplato|cenefa|column|pilar|viga|duct|shaft|ductaje|meson|mesa|isla|cocina|cocinilla|horno|anafe|quemador|plancha|freidora|campana|extractor|refriger|congelador|freezer|conservador|camara|lavaplato|lavamano|lavafondo|lavadero|estante|repisa|mueble|equipo|recinto|pieza|sala|bodega|bano|comedor|pasillo|cota|medida|cielo|piso|escalera|largo|ancho|alto|altura|metro|centimetro|milimetro|cm|mm)/;

/** ¿Habla de algo que está o podría estar en el plano? Eso sí le sirve a quien lee el plano. */
export function aboutPlan(said: string): boolean {
  const text = bare(said);
  return PIECES.test(text) || CHANGES.test(text) || /\d/.test(text);
}

/** Lo que contesta la maqueta, o el render, a lo que no entendió. */
export const sceneHelp = (space: "maqueta" | "render"): string =>
  space === "maqueta"
    ? "No le entendí. En la maqueta puedo poner terminaciones («el piso de porcelanato gris»), agregar y mover muros y equipos («agregue un muro a 1,50 del de la derecha») y pasar al render («renderiza»)."
    : "No le entendí. En el render puedo sacar una foto («saca una foto»), cambiar terminaciones («los muros con azulejo blanco») y agregar o mover muros y equipos.";
