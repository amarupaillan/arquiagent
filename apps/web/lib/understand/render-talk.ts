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

/** Lo que se dice antes de pedir, sin cambiar el pedido. */
const LEAD = String.raw`(?:(?:listo|lista|ok|okey|bueno|buena|bien|perfecto|gracias|ya|ahora|entonces|y|oye|oiga|mira|mire|por favor|porfa|porfavor|si|me|nos|le|se|puede|puedes|podria|podrias|puedo|podemos|quiero|quisiera|necesito|gustaria|que|vamos a|a ver) )*`;
const TAKE = String.raw`(?:(?:sac(?:a|as|ar)|saqu(?:e|es|en)|tom(?:a|as|ar|e|es|en)|ha(?:z|ga|gas|gan|cer|ce|ces)|gener(?:a|ar|e|es)|crear?|cree)(?:me|le|les|nos)?)`;
const SHOW = String.raw`(?:(?:quiero|quisiera|necesito|da|de|dar)(?:me)?|muestr[ae](?:me|nos)?|mostrar(?:me|nos)?)`;
const PICTURE = "(?:fotos?|fotografias?|imagen|imagenes)";
const A = "(?:una|otra|unas|otras|mas|nueva|buena|linda|bonita|ahora|altiro|por favor)";
const LIKE = String.raw`(?: (?:(?:hiper|foto)?realistas?|nueva|buena|linda|bonita|final|ahora|ya|altiro|gracias|por favor|porfa))*`;
/** "La foto" también puede ser la del croquis: esa solo se pide sacándola. */
const PHOTO = new RegExp(
  `^${LEAD}(?:${TAKE}(?: (?:${A}|la|las))*|${SHOW}(?: ${A})+) ${PICTURE}\\b${LIKE}(?<rest>.*)$`,
);
const RENDERS = new RegExp(
  String.raw`^${LEAD}render(?:iza|izar|ize|ice|icen)(?:me|nos)?(?:l[aeo]s?)?\b${LIKE}(?<rest>.*)$`,
);
/** De qué o desde dónde. No pide nada más ni habla de la foto del papel. */
const ABOUT =
  /^(?: (?:de|del|a|al|desde|en|hacia|por|para|el|la|los|las|lo|todo|toda|esto|asi)\b.*)?$/;
const MORE =
  /\d|\b(?:croquis|papel|referencia|dibujo|cuaderno|con|sin|pero|mide|miden|falta|faltan|sale|aparece)\b/;

const NOUN = /^renders?$/;
const REAL = /^(?:hiper|foto)?realistas?$/;
const ASKS =
  /^(?:sac(?:a|ar)|saque|toma|tome|haz|haga|hacer|genera|genere|crea|crear|muestra|muestre|mostrar|deme|dame)(?:me|nos)?$/;
const LATER = /\bver (?:\w+ )?como (?:va a quedar|quedaria|quedara|se veria|se va a ver)\b/;
/** "Hazlo como en el render" habla de lo que ya se ve ahí. */
const ALREADY = /\bcomo (?:sale )?(?:en )?(?:el |un )?render/;

/**
 * Lo que puede acompañar a "el render" sin cambiarlo. Con cualquier otra palabra la frase dice algo
 * más ("el render se ve oscuro") y no es un pedido limpio.
 */
const AROUND = new Set(
  (
    "por favor porfa porfavor ahora ya listo ok bueno gracias y oye oiga a al de del el la los las lo " +
    "un una uno otra otro me nos se le te que como esto eso esta este asi proyecto cocina local plano " +
    "maqueta modo todo toda completo completa final nuevo nueva buena buen bonita linda va quedar " +
    "quedaria quedara veria ver vea verlo verla puede puedes podria podrias puedo podemos quiero " +
    "quisiera necesito gustaria abre abra abrir ir vamos pasa pase pasar pasemos lleva lleve llevame " +
    "lleveme en tener para mi"
  ).split(" "),
);

/** ¿Pide el render o una foto, y nada más? null: es otra cosa. */
export function askRender(said: string): RenderAsk | null {
  if (tellsPast(said)) return null;
  const text = bare(said);
  const clean = (match: RegExpExecArray | null): boolean => {
    const rest = match?.groups?.rest;
    return rest !== undefined && ABOUT.test(rest) && !MORE.test(rest) && !CHANGES.test(rest);
  };
  if (clean(PHOTO.exec(text))) return { kind: "photo" };
  if (clean(RENDERS.exec(text))) return { kind: "render" };
  if (ALREADY.test(text)) return null;
  const words = text.split(" ");
  const known = (word: string): boolean =>
    AROUND.has(word) || [NOUN, REAL, ASKS].some((kind) => kind.test(word));
  if (!words.every(known)) return null;
  return words.some((word) => NOUN.test(word)) || LATER.test(text) ? { kind: "open" } : null;
}

const VERBS =
  "agreg|anad|pon(?:ga|er|le|gale|gales)?\\b|coloc|coloqu|muev|mov|corr[eai]|borr|elimin|quit|bot[ae]|cambi|agrand|achic|alarg|acort|gir|rot|levant|constru|divid|separ|pint";
const CHANGES = new RegExp(`\\b(?:${VERBS})`);
const PIECES =
  /\b(?:muro|muralla|pared|tabique|puert|ventan|vano|pasad|pasaplato|cenefa|column|pilar|viga|duct|shaft|ductaje|meson|mesa|isla|cocina|cocinilla|horno|anafe|quemador|plancha|freidora|campana|extractor|refriger|refri|congelador|freezer|conservador|camara (?:de (?:frio|congelado)|frigorifica)|lavaplato|lavamano|lavafondo|lavadero|estante|repisa|mueble|equipo|recinto|pieza|sala|bodega|bano|comedor|pasillo|luz libre|cota|medida|cielo|piso|escalera)/;
const SIZES = /\b(?:largo|ancho|ancha|alto|alta|altura|metros?|centimetros?|milimetros?|cm|mm)\b/;
/** Cómo se mira o se ilumina: el plano no sabe nada de eso. */
const LOOKS =
  /\b(?:luz|luces|ilumin\w*|camara|vista|angulo|sombras?|brillo|oscur\w*|clar[oa]|foto\w*|imagen|render\w*)\b/;
/** "Córralo", "lo quiero correr", "borre esto". El artículo de "los colores" no cuenta. */
const THAT = new RegExp(
  `\\b(?:${VERBS})\\w*l[aeo]s?\\b|\\bl[aeo]s? (?:puede|podria|quiero|quisiera|necesito|hay que)|\\b(?:est|es)[aeo]s?\\b`,
);
/** Una medida con su unidad. A la cámara también se le dicen, y esas no son del plano. */
const MEASURED = /\d ?(?:grados?|metros?|centimetros?|milimetros?|cms?|mm|mts?|m)\b/;
const CAMERA = /\b(?:camara|lente|vista|render\w*|foto\w*)\b/;

/**
 * ¿Habla de algo que está o podría estar en el plano? Eso sí le sirve a quien lee el plano.
 * `picked`: hay una pieza elegida, y "córrala" habla de ella.
 */
export function aboutPlan(said: string, picked = false): boolean {
  const text = bare(said);
  if (PIECES.test(text)) return true;
  if (MEASURED.test(text) && !CAMERA.test(text)) return true;
  if (LOOKS.test(text)) return false;
  return SIZES.test(text) || /\d/.test(text) || (CHANGES.test(text) && (picked || THAT.test(text)));
}

/** "El render se ve muy oscuro": habla de cómo se ve, no de una terminación oscura. */
export function aboutLight(said: string): boolean {
  const text = bare(said);
  return /\b(?:render\w*|foto\w*|luz|luces|ilumin\w*|camara)\b/.test(text) && !PIECES.test(text);
}

/**
 * "Corre la puerta 20": un cambio de una pieza, y no la respuesta a una pregunta. Con una elegida
 * (`picked`) basta "córrela 20".
 */
export function ordersPiece(said: string, picked = false): boolean {
  const text = bare(said);
  return CHANGES.test(text) && (picked || PIECES.test(text));
}

/** Lo que contesta la maqueta, o el render, a lo que no entendió. */
export const sceneHelp = (space: "maqueta" | "render"): string =>
  space === "maqueta"
    ? "No le entendí. En la maqueta puedo poner terminaciones («el piso de porcelanato gris»), agregar y mover muros y equipos («agregue un muro a 1,50 del de la derecha») y pasar al render («renderiza»)."
    : "No le entendí. En el render puedo sacar una foto («saca una foto»), cambiar terminaciones («los muros con azulejo blanco») y agregar o mover muros y equipos.";
