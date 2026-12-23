/**
 * Colours by the name a person in Chile gives them, and the sums that derive one colour from
 * another. The sums are done in OKLab, where equal steps look equal.
 */
export type Rgb = readonly [number, number, number];

/** Whites stay under 0.93, as real paint does: light has to show on them. */
export const COLOURS: readonly { readonly name: string; readonly hex: string }[] = [
  ["blanco", "#e9e8e4"],
  ["blanco invierno", "#e3dccb"],
  ["blanco roto", "#dedcd6"],
  ["hueso", "#dcd3bd"],
  ["marfil", "#e8dfc4"],
  ["crema", "#e6d6ae"],
  ["gris perla", "#d3d4d1"],
  ["gris claro", "#c3c5c4"],
  ["gris", "#9a9b99"],
  ["plomo", "#7b848a"],
  ["gris oscuro", "#66696a"],
  ["grafito", "#55595b"],
  ["antracita", "#3a3e42"],
  ["negro", "#1f2022"],
  ["beige", "#c4b8a3"],
  ["arena", "#cdb891"],
  ["taupe", "#8b7f74"],
  ["camel", "#b98a56"],
  ["café claro", "#9c7657"],
  ["café", "#6b4a35"],
  ["café oscuro", "#46301f"],
  ["chocolate", "#4b2e25"],
  ["terracota", "#b8674a"],
  ["rojo ladrillo", "#8f4433"],
  ["óxido", "#96502b"],
  ["rojo", "#a82a26"],
  ["rojo oscuro", "#761d1c"],
  ["burdeos", "#6a2430"],
  ["concho de vino", "#582029"],
  ["coral", "#dd7a63"],
  ["salmón", "#e3a48d"],
  ["damasco", "#e5b183"],
  ["naranjo", "#d9722b"],
  ["mostaza", "#c4992f"],
  ["ocre", "#b88a43"],
  ["dorado", "#b7995a"],
  ["amarillo", "#e2bd38"],
  ["amarillo claro", "#ead78c"],
  ["verde claro", "#a5c39a"],
  ["verde", "#4c8a55"],
  ["verde oscuro", "#2d5638"],
  ["verde botella", "#1f4536"],
  ["verde inglés", "#2f5a4a"],
  ["verde oliva", "#6f7043"],
  ["verde musgo", "#56613b"],
  ["verde salvia", "#97a68c"],
  ["verde menta", "#a9d3bf"],
  ["verde agua", "#b4d3cb"],
  ["verde limón", "#a6c044"],
  ["turquesa", "#3aa6a0"],
  ["calipso", "#2a9db8"],
  ["celeste", "#9cc3da"],
  ["azul claro", "#7ba3c6"],
  ["azul", "#2f62a0"],
  ["azul oscuro", "#22446f"],
  ["azul rey", "#24489c"],
  ["azul marino", "#1f2f4a"],
  ["azul petróleo", "#1f4f5c"],
  ["azul acero", "#5f7f97"],
  ["lila", "#b9a5cf"],
  ["lavanda", "#c9c3e0"],
  ["morado", "#6a4586"],
  ["fucsia", "#c23a7c"],
  ["rosado", "#e0a9b1"],
  ["palo rosa", "#c99f98"],
].map(([name, hex]) => ({ name: name as string, hex: hex as string }));

/** Other words for a colour of the list. */
const ALSO: Readonly<Record<string, string>> = {
  "gris grafito": "grafito",
  "gris antracita": "antracita",
  marrón: "café",
  naranja: "naranjo",
  rosa: "rosado",
  violeta: "morado",
  "blanco hueso": "hueso",
  burdeo: "burdeos",
  "verde petróleo": "azul petróleo",
};

export const rgbOf = (hex: string): Rgb => {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

type Lab = readonly [l: number, a: number, b: number];

const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const encoded = (c: number): number =>
  c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;

function labOf(hex: string): Lab {
  const [r, g, b] = rgbOf(hex).map(linear) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function hexOf([L, a, b]: Lab): string {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return `#${rgb
    .map((c) =>
      Math.round(255 * encoded(Math.min(1, Math.max(0, c))))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** 0 black, 1 white, as the eye sees it. */
export const lightnessOf = (hex: string): number => labOf(hex)[0];

/** The same hue, lighter or darker by `by`, with its strength multiplied by `strength`. */
export function toned(hex: string, by: number, strength = 1): string {
  const [l, a, b] = labOf(hex);
  return hexOf([Math.min(0.97, Math.max(0.12, l + by)), a * strength, b * strength]);
}

/** From one colour towards another: `t` 0 is the first and 1 the second. */
export function mixed(from: string, to: string, t: number): string {
  const [a, b] = [labOf(from), labOf(to)];
  return hexOf([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
}

/** How different two colours look. The hue counts twice: a grey must not be called green. */
function apart(p: Lab, q: Lab): number {
  return Math.hypot(p[0] - q[0], 2 * (p[1] - q[1]), 2 * (p[2] - q[2]));
}

const LABS = COLOURS.map(({ name, hex }) => ({ name, lab: labOf(hex) }));

/** The colour of the list that looks nearest. */
export function colourName(hex: string): string {
  const lab = labOf(hex);
  return LABS.reduce((best, c) => (apart(c.lab, lab) < apart(best.lab, lab) ? c : best)).name;
}

/** Drops accents, gender and number: "negras" and "negro" are one word. */
const fold = (word: string): string => {
  const plain = word
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .toLowerCase();
  return plain.length <= 3
    ? plain
    : plain
        .replace(/s$/, "")
        .replace(/[aoe]$/, "")
        .replace(/s$/, "");
};

const wordsOf = (text: string): string[] => text.match(/[\p{L}\p{Mn}\d]+/gu) ?? [];

const LEXICON = [
  ...COLOURS.map(({ name, hex }) => ({ said: name, name, hex })),
  ...Object.entries(ALSO).map(([said, name]) => ({
    said,
    name,
    hex: COLOURS.find((c) => c.name === name)?.hex ?? "",
  })),
]
  .map((c) => ({ ...c, words: wordsOf(c.said).map(fold) }))
  .sort((a, b) => b.words.length - a.words.length || b.said.length - a.said.length);

const VERY = new Set(["muy", "bien", "super"].map(fold));
const LIGHT = /^(?:clar|clarit|palid)$/;
const DARK = /^(?:oscur|oscurit)$/;

export interface FoundColour {
  readonly name: string;
  readonly hex: string;
  /** The words of the text that say it, folded, and the text without them. */
  readonly words: readonly string[];
  readonly rest: string;
}

/** The colour that a phrase names, with the words that name it apart from the rest. */
export function findColour(text: string): FoundColour | undefined {
  const words = wordsOf(text);
  const folded = words.map(fold);
  for (const colour of LEXICON) {
    const size = colour.words.length;
    const at = folded.findIndex((_, i) => colour.words.every((w, k) => folded[i + k] === w));
    if (at < 0) continue;
    let end = at + size;
    const very = VERY.has(folded[end] ?? "");
    const tone = folded[end + (very ? 1 : 0)] ?? "";
    const light = LIGHT.test(tone);
    const known = { name: colour.name, hex: colour.hex };
    let found = known;
    if (light || DARK.test(tone)) {
      end += very ? 2 : 1;
      found = {
        name: `${colour.name} ${very ? "muy " : ""}${light ? "claro" : "oscuro"}`,
        hex: light ? lighter(colour.hex, very) : darker(colour.hex, very),
      };
    }
    return {
      ...found,
      words: folded.slice(at, end),
      rest: [...words.slice(0, at), ...words.slice(end)].join(" "),
    };
  }
  return undefined;
}

function lighter(hex: string, very: boolean): string {
  const l = lightnessOf(hex);
  return toned(hex, (0.94 - l) * (very ? 0.7 : 0.4), very ? 0.55 : 0.8);
}
function darker(hex: string, very: boolean): string {
  return toned(hex, -lightnessOf(hex) * (very ? 0.48 : 0.27), very ? 0.7 : 0.85);
}

/** The colour a phrase names: "gris claro", "negra", "azul petróleo oscuro". The longest name wins. */
export function colourNamed(text: string): { name: string; hex: string } | undefined {
  const found = findColour(text);
  return found && { name: found.name, hex: found.hex };
}
