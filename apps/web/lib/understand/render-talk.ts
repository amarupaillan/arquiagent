import { tellsPast } from "./phrase.ts";

/** Lo que se le puede pedir al render con palabras. */
export type RenderAsk =
  /** "Quiero ver el render": abrirlo. */
  | { kind: "open" }
  /** "Renderiza": abrirlo; si ya está abierto, la foto. */
  | { kind: "render" }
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

const PICTURE = /^(?:fotos?|fotografias?|imagen|imagenes)$/;
const TAKES =
  /^(?:sa[cq]|tom|hag|haz|hac|gener|cre|quier|quisier|necesit|muestr|mostr|de$|deme$|da$|dame$)/;
const REAL = /^(?:hiper|foto)?realistas?$/;
const NOUN = /^renders?$/;
const DOES = /^render(?:iza|ize|ice|iz|ic|e)(?:r|n)?(?:me|nos)?(?:l[aeo]s?)?$/;
const LATER = /\bver (?:\w+ )?como (?:va a quedar|quedaria|quedara|se veria|se va a ver)\b/;

/**
 * Lo que puede acompañar al pedido sin cambiarlo. Con cualquier otra palabra la frase dice algo más
 * ("la foto como referencia, el muro mide 3,20"; "el render se ve oscuro") y no es un pedido limpio.
 */
const AROUND = new Set(
  (
    "por favor porfa porfavor ahora ya oye oiga a al de del el la los las lo un una uno otra otro me " +
    "nos se le te que como esto eso esta este asi proyecto cocina local plano maqueta modo todo toda " +
    "completo completa final nuevo nueva buena buen bonita linda va quedar quedaria quedara veria ver " +
    "vea verlo verla puede puedes podria podrias puedo podemos quiero quisiera necesito gustaria abre " +
    "abra abrir ir vamos pasa pase pasar pasemos lleva lleve llevame lleveme en hacer tener para mi"
  ).split(" "),
);

/** ¿Pide el render o una foto, y nada más? null: es otra cosa. */
export function askRender(said: string): RenderAsk | null {
  if (tellsPast(said)) return null;
  const words = bare(said).split(" ");
  const extra = words.filter(
    (word) => ![PICTURE, TAKES, REAL, NOUN, DOES].some((known) => known.test(word)),
  );
  if (!extra.every((word) => AROUND.has(word))) return null;
  if (words.some((word) => DOES.test(word))) return { kind: "render" };
  if (words.some((word) => PICTURE.test(word)) && words.some((word) => TAKES.test(word))) {
    return { kind: "photo" };
  }
  return words.some((word) => NOUN.test(word)) || LATER.test(words.join(" "))
    ? { kind: "open" }
    : null;
}

const CHANGES =
  /\b(?:agreg|anad|pon(?:ga|er|le|gale|gales)?\b|coloc|coloqu|muev|mov|corr[eai]|borr|elimin|quit|bot[ae]|cambi|agrand|achic|alarg|acort|gir|rot|levant|constru|divid|separ|pint)/;
const PIECES =
  /\b(?:muro|muralla|pared|tabique|puert|ventan|vano|pasad|pasaplato|cenefa|column|pilar|viga|duct|shaft|ductaje|meson|mesa|isla|cocina|cocinilla|horno|anafe|quemador|plancha|freidora|campana|extractor|refriger|refri|congelador|freezer|conservador|camara (?:de (?:frio|congelado)|frigorifica)|lavaplato|lavamano|lavafondo|lavadero|estante|repisa|mueble|equipo|recinto|pieza|sala|bodega|bano|comedor|pasillo|cota|medida|cielo|piso|escalera)/;
const SIZES = /\b(?:largo|ancho|ancha|alto|alta|altura|metros?|centimetros?|milimetros?|cm|mm)\b/;
/** Cómo se mira o se ilumina: el plano no sabe nada de eso. */
const LOOKS =
  /\b(?:luz|luces|ilumin\w*|camara|vista|angulo|sombras?|brillo|oscur\w*|clar[oa]|foto\w*|imagen|render\w*)\b/;
const THAT = /l[aeo]s?\b|\b(?:est|es)[aeo]s?\b/;

/**
 * ¿Habla de algo que está o podría estar en el plano? Eso sí le sirve a quien lee el plano.
 * `picked`: hay una pieza elegida, y "córrala" habla de ella.
 */
export function aboutPlan(said: string, picked = false): boolean {
  const text = bare(said);
  if (PIECES.test(text)) return true;
  if (LOOKS.test(text)) return false;
  return SIZES.test(text) || /\d/.test(text) || (CHANGES.test(text) && (picked || THAT.test(text)));
}

/** "El render se ve muy oscuro": habla de cómo se ve, no de una terminación oscura. */
export function aboutLight(said: string): boolean {
  const text = bare(said);
  return /\b(?:render\w*|foto\w*|luz|luces|ilumin\w*|camara)\b/.test(text) && !PIECES.test(text);
}

/** "Corre la puerta 20": un cambio de una pieza, y no la respuesta a una pregunta. */
export function ordersPiece(said: string): boolean {
  const text = bare(said);
  return CHANGES.test(text) && PIECES.test(text);
}

/** Lo que contesta la maqueta, o el render, a lo que no entendió. */
export const sceneHelp = (space: "maqueta" | "render"): string =>
  space === "maqueta"
    ? "No le entendí. En la maqueta puedo poner terminaciones («el piso de porcelanato gris»), agregar y mover muros y equipos («agregue un muro a 1,50 del de la derecha») y pasar al render («renderiza»)."
    : "No le entendí. En el render puedo sacar una foto («saca una foto»), cambiar terminaciones («los muros con azulejo blanco») y agregar o mover muros y equipos.";
