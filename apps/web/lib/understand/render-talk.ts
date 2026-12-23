import { isVerb, tellsPast } from "./phrase.ts";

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
const LEAD = String.raw`(?:(?:listo|lista|ok|okey|dale|esta bien|claro|eso|po|bueno|buena|bien|perfecto|gracias|ya|ahora|entonces|y|oye|oiga|mira|mire|por favor|porfa|porfavor|si|me|nos|le|se|puede|puedes|podria|podrias|puedo|podemos|quiero|quisiera|necesito|gustaria|que|vamos a|a ver) )*`;
const TAKE = String.raw`(?:(?:sac(?:a|as|ar)|saqu(?:e|es|en)|tom(?:a|as|ar|e|es|en)|ha(?:z|ga|gas|gan|cer|ce|ces)|gener(?:a|ar|e|es)|crear?|cree)(?:me|le|les|nos)?)`;
const SHOW = String.raw`(?:(?:quiero|quisiera|necesito|da|de|dar)(?:me)?|muestr[ae](?:me|nos)?|mostrar(?:me|nos)?)`;
const PICTURE = "(?:fotos?|fotografias?|imagen|imagenes)";
const A = "(?:una|otra|unas|otras|mas|nueva|buena|linda|bonita|ahora|altiro|por favor)";
const LIKE = String.raw`(?: (?:(?:hiper|foto)?realistas?|nueva|buena|linda|bonita|final|ahora|ya|altiro|gracias|por favor|porfa))*`;
const POLITE = String.raw`(?: (?:por favor|porfa|porfavor|gracias|ahora|ya|altiro|po|entonces))*`;
const HERE = "(?:aqui|aca|ahi|alla|alli|asi|esto|todo|toda)";
const THE = "(?:el|la|los|las|este|esta|ese|esa|mi|un|una)";
/** Palabras que después de "de" o "en" hablan del papel, o de usar la foto para otra cosa. */
const PAPER =
  "(?!(?:base|guia|muestra|ejemplo|modelo|referencia|croquis|papel|dibujo|cuaderno|apoyo|celular|telefono)\\b)";
/** "De la cocina", "desde la puerta": de qué, o desde dónde. Lo que siga ya es otro pedido. */
const PLACE = `(?: (?:de|del|a|al|desde|en|hacia|por|para) (?:${HERE}|(?:${THE} )?${PAPER}[a-zñ]+))`;
/** "La foto" también puede ser la del croquis: esa solo se pide sacándola. */
const TAKING = `^${LEAD}(?:${TAKE}(?: (?:${A}|la|las))*|${SHOW}(?: ${A})+|otra) ${PICTURE}\\b`;
const PHOTO = new RegExp(`${TAKING}${LIKE}(?: ${HERE})?${PLACE}{0,3}${LIKE}${POLITE}$`);
/** Lo que se renderiza es un lugar: "el piso de madera" es una terminación. */
const ROOM =
  "(?:cocina|local|proyecto|plano|maqueta|bodega|comedor|sala|salon|pasillo|bano|terraza|barra|recinto|pieza|lugar)";
const RENDERS = new RegExp(
  `^${LEAD}render(?:iza|izar|ize|ice|icen)(?:me|nos)?(?:l[aeo]s?)?\\b${LIKE}(?: ${HERE})?` +
    `(?: (?:a |de |en )?${THE} ${ROOM}(?: de (?:ventas|frio|lavado|preparacion|estar))?)?` +
    `(?: desde (?:${HERE}|(?:${THE} )?[a-zñ]+))?${LIKE}${POLITE}$`,
);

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
    "dale po bodega comedor sala salon pasillo bano terraza barra recinto " +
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
  if (PHOTO.test(text)) return { kind: "photo" };
  if (RENDERS.test(text)) return { kind: "render" };
  if (ALREADY.test(text)) return null;
  const words = text.split(" ");
  const known = (word: string): boolean =>
    AROUND.has(word) || [NOUN, REAL, ASKS].some((kind) => kind.test(word));
  if (!words.every(known)) return null;
  return words.some((word) => NOUN.test(word)) || LATER.test(text) ? { kind: "open" } : null;
}

const TAKES = new RegExp(TAKING);
/**
 * "Saca una foto de la cocina y deja los muros blancos": pide una foto y algo más. No es una
 * terminación que haya que sacar.
 */
export const asksPhoto = (said: string): boolean => TAKES.test(bare(said));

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
  `\\b(?:${VERBS})\\w*l[ao]s?\\b|\\bl[ao]s? (?:puede|podria|quiero|quisiera|necesito|hay que)|\\b(?:est|es)[aeo]s?\\b`,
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
  // "La puerta da a la calle" no manda nada: el verbo de una orden va primero.
  const first = text.replace(new RegExp(`^${LEAD}`), "").split(" ")[0] ?? "";
  return (CHANGES.test(text) || isVerb(first)) && (picked || PIECES.test(text));
}

/** Lo que contesta la maqueta, o el render, a lo que no entendió. */
export const sceneHelp = (space: "maqueta" | "render"): string =>
  space === "maqueta"
    ? "No le entendí. En la maqueta puedo poner terminaciones («el piso de porcelanato gris»), cambiar cómo está hecha una pieza («la segunda repisa de rejilla»), agregar y mover muros y equipos («agregue un muro a 1,50 del de la derecha») y pasar al render («renderiza»)."
    : "No le entendí. En el render puedo sacar una foto («saca una foto»), cambiar terminaciones («los muros con azulejo blanco») y agregar o mover muros y equipos.";
