import type { Material } from "./scene.ts";

/**
 * Finishes a kitchen designer really specifies in Chile. Every drawing is ours (patterns.ts), so
 * there is no licence to track. `color` is the average of the drawing: use it alone when there is
 * no texture, never multiplied by it. Whites stay under 0.93 so that light still shows on them.
 *
 * Tiles are named width x height as they come; `rotation: 90` lays them the other way.
 */
type Rgb = readonly [number, number, number];
type Params = Readonly<Record<string, number | string>>;

const rgb = (hex: string): Rgb => {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

const make = (
  key: string,
  name: string,
  group: Material["group"],
  hex: string,
  roughness: number,
  texture?: readonly [pattern: string, w: number, h: number, params?: Params],
  more: { readonly metalness?: number; readonly opacity?: number } = {},
): Material => ({
  key,
  name,
  group,
  color: rgb(hex),
  metalness: more.metalness ?? 0,
  roughness,
  ...(more.opacity === undefined ? {} : { opacity: more.opacity }),
  ...(texture
    ? {
        texture: {
          tile_mm: { w: texture[1], h: texture[2] },
          pattern: texture[0],
          ...(texture[3] ? { params: texture[3] } : {}),
        },
      }
    : {}),
  licence: "own",
});

const paint = (key: string, name: string, hex: string, group: Material["group"] = "wall") =>
  make(key, name, group, hex, 0.85, ["plaster", 600, 600]);

const LIST: readonly Material[] = [
  // Walls
  make("ceramica_blanca_20x20", "Cerámica blanca 20 × 20", "wall", "#e6e7e4", 0.18, [
    "tile",
    800,
    800,
    { tile_w: 200, tile_h: 200, joint: 3, joint_color: "#b9b8b2", vary: 0.012 },
  ]),
  make("ceramica_blanca_30x60", "Cerámica blanca 30 × 60", "wall", "#e8e8e5", 0.2, [
    "tile",
    1200,
    1200,
    { tile_w: 300, tile_h: 600, joint: 2.5, joint_color: "#9b9a95", vary: 0.01 },
  ]),
  make("ceramica_gris_30x60", "Cerámica gris 30 × 60", "wall", "#a9aaa8", 0.4, [
    "tile",
    1200,
    1200,
    { tile_w: 300, tile_h: 600, joint: 2.5, joint_color: "#747470", vary: 0.02, mottle: 0.035 },
  ]),
  make("azulejo_metro_blanco", "Azulejo metro blanco 15 × 7,5", "wall", "#e4e4df", 0.12, [
    "tile",
    600,
    600,
    { tile_w: 150, tile_h: 75, joint: 2.5, joint_color: "#a9a7a0", vary: 0.02, bond: 0.5, edge: 6 },
  ]),
  make("azulejo_metro_verde", "Azulejo metro verde 15 × 7,5", "wall", "#2f5a4a", 0.12, [
    "tile",
    600,
    600,
    { tile_w: 150, tile_h: 75, joint: 2.5, joint_color: "#9b9a92", vary: 0.12, bond: 0.5, edge: 6 },
  ]),
  paint("pintura_blanca", "Pintura blanca", "#e9e8e4"),
  paint("pintura_blanco_invierno", "Pintura blanco invierno", "#e3dccb"),
  paint("pintura_gris_claro", "Pintura gris claro", "#c3c5c4"),
  paint("pintura_gris_grafito", "Pintura gris grafito", "#55595b"),
  make("pvc_sanitario_blanco", "Panel PVC sanitario blanco", "wall", "#e7eaea", 0.3, [
    "tile",
    1000,
    1000,
    { tile_w: 250, tile_h: 0, joint: 3, joint_color: "#b3b8b9", vary: 0 },
  ]),
  // Floors
  make("porcelanato_gris_60x60", "Porcelanato gris 60 × 60", "floor", "#9a9a97", 0.45, [
    "tile",
    1200,
    1200,
    { tile_w: 600, tile_h: 600, joint: 3, joint_color: "#6f6f6c", vary: 0.03, mottle: 0.09 },
  ]),
  make("porcelanato_beige_60x60", "Porcelanato beige 60 × 60", "floor", "#c4b8a3", 0.45, [
    "tile",
    1200,
    1200,
    { tile_w: 600, tile_h: 600, joint: 3, joint_color: "#94897a", vary: 0.03, mottle: 0.08 },
  ]),
  make("gres_rojo_20x20", "Baldosa roja de gres 20 × 20", "floor", "#8a4532", 0.7, [
    "tile",
    800,
    800,
    {
      tile_w: 200,
      tile_h: 200,
      joint: 7,
      joint_color: "#766d65",
      vary: 0.09,
      mottle: 0.12,
      speckle: 0.09,
    },
  ]),
  make("epoxico_gris", "Piso epóxico gris", "floor", "#8b9194", 0.28, [
    "flake",
    800,
    800,
    { size: 5, density: 0.2, light: "#c3c8ca", dark: "#555b5f" },
  ]),
  make("epoxico_rojo", "Piso epóxico rojo", "floor", "#8c3a31", 0.28, [
    "flake",
    800,
    800,
    { size: 5, density: 0.14, light: "#b8695d", dark: "#5a231e" },
  ]),
  make("hormigon_afinado", "Hormigón afinado", "floor", "#9b9994", 0.75, ["concrete", 2000, 2000]),
  // Ceilings
  make("cielo_americano_60x60", "Cielo americano blanco 60 × 60", "ceiling", "#dfdfda", 0.95, [
    "acoustic",
    1200,
    1200,
    { tile_w: 600, tile_h: 600, bar: 24, bar_color: "#e8e8e5" },
  ]),
  paint("cielo_yeso_carton", "Cielo de yeso cartón blanco", "#ebeae7", "ceiling"),
  // Metals
  make(
    "acero_inoxidable",
    "Acero inoxidable cepillado",
    "metal",
    "#c4c5c5",
    0.32,
    ["brushed", 600, 600, { amount: 0.1 }],
    { metalness: 1 },
  ),
  make(
    "acero_galvanizado",
    "Acero galvanizado",
    "metal",
    "#b0b6b9",
    0.45,
    ["spangle", 300, 300, { size: 11, amount: 0.1 }],
    { metalness: 1 },
  ),
  make(
    "acero_oscuro",
    "Acero oscuro",
    "metal",
    "#4a4c4e",
    0.4,
    ["brushed", 600, 600, { amount: 0.1 }],
    { metalness: 1 },
  ),
  make("aluminio_blanco", "Aluminio blanco", "metal", "#e2e3e2", 0.4),
  make("aluminio_negro", "Aluminio negro", "metal", "#26282a", 0.45),
  make("fierro_fundido", "Fierro fundido", "metal", "#2b2b2c", 0.7, [
    "plaster",
    150,
    150,
    { depth: 0.15, vary: 0.12 },
  ]),
  // Woods
  make("roble", "Madera de roble claro", "wood", "#b3946c", 0.55, [
    "wood",
    600,
    1200,
    { dark: "#86643f", rings: 9 },
  ]),
  make("madera_oscura", "Madera oscura de nogal", "wood", "#5d4130", 0.5, [
    "wood",
    600,
    1200,
    { dark: "#372319", rings: 11 },
  ]),
  // Stones
  make("granito_gris", "Granito gris", "stone", "#8f8d8b", 0.2, [
    "granite",
    400,
    400,
    { size: 3.6, light: "#c9c6c1", dark: "#434345" },
  ]),
  make("granito_negro", "Granito negro", "stone", "#2b2c2f", 0.12, [
    "granite",
    400,
    400,
    { size: 3, light: "#585b60", dark: "#141517" },
  ]),
  make("terrazo_blanco", "Terrazo blanco", "stone", "#c9c5bc", 0.3, [
    "terrazzo",
    600,
    600,
    { size: 22, ground: "#d9d6ce", chips: "#8d8a84,#b8a58c,#5f6062,#f0eee8,#a7755c" },
  ]),
  // Glass and others
  make("vidrio", "Vidrio transparente", "glass", "#dbe8e5", 0.03, undefined, { opacity: 0.22 }),
  make("esmalte_blanco", "Esmalte blanco de artefacto", "other", "#e8e9e9", 0.22),
  make("puerta_blanca", "Puerta blanca lisa", "other", "#dedcd6", 0.5),
  make("goma_negra", "Goma negra", "other", "#222223", 0.9, [
    "plaster",
    150,
    150,
    { depth: 0.1, vary: 0.08 },
  ]),
  make("sin_definir", "Sin definir", "other", "#bdbab4", 0.8),
];

export const MATERIALS: Readonly<Record<string, Material>> = Object.fromEntries(
  LIST.map((m) => [m.key, m]),
);

/** What each piece looks like until somebody chooses. Plain on purpose: it promises nothing. */
export const DEFAULT_LOOKS: Readonly<Record<string, string>> = {
  wall: "pintura_blanca",
  floor: "hormigon_afinado",
  ceiling: "cielo_yeso_carton",
  soffit: "pintura_blanca",
  steel: "acero_inoxidable",
  steel_dark: "acero_oscuro",
  glass: "vidrio",
  door: "puerta_blanca",
  window_frame: "aluminio_blanco",
  column: "pintura_blanca",
  duct: "acero_galvanizado",
  counter: "acero_inoxidable",
  rubber: "goma_negra",
  burner: "fierro_fundido",
  white_appliance: "esmalte_blanco",
  lamp: "aluminio_blanco",
  lamp_dark: "aluminio_negro",
  // The ones who draw it make it shine.
  lamp_glow: "esmalte_blanco",
  unknown: "sin_definir",
};

/**
 * What a tap is made of until somebody chooses. It is not in the catalogue: it is not something that is
 * put on a wall or a counter.
 */
export const CHROME: Material = {
  key: "cromo",
  name: "Cromado brillante",
  group: "metal",
  color: [0.85, 0.855, 0.86],
  metalness: 1,
  roughness: 0.1,
  licence: "own",
};
const TAP = /\/(faucet|tap)_/;

/** What a piece looks like until somebody chooses. */
export const usualMaterial = (solid: { readonly id: string; readonly look: string }): Material =>
  TAP.test(solid.id) ? CHROME : lookMaterial(solid.look);

/** Ids come from people and from a model: `constructor` is not a material. */
export const materialOf = (key: string): Material | undefined =>
  Object.hasOwn(MATERIALS, key) ? MATERIALS[key] : undefined;

export const lookMaterial = (look: string): Material => {
  const key = Object.hasOwn(DEFAULT_LOOKS, look) ? DEFAULT_LOOKS[look] : undefined;
  const material = materialOf(key ?? "sin_definir");
  if (!material) throw new Error(`DEFAULT_LOOKS.${look} names a material that does not exist`);
  return material;
};

const GROUP_WORDS: Readonly<Record<Material["group"], string>> = {
  wall: "muro pared revestimiento",
  floor: "piso suelo pavimento",
  ceiling: "cielo techo cielorraso",
  metal: "metal",
  wood: "madera",
  stone: "piedra cubierta meson",
  glass: "vidrio cristal",
  other: "",
};

/** Other names people use for the same thing. */
const ALIASES: readonly (readonly [keyPrefix: string, words: string])[] = [
  ["ceramica", "azulejo baldosa palmeta"],
  ["azulejo", "ceramica subway biselado palmeta"],
  ["porcelanato", "ceramica baldosa palmeta gres"],
  ["gres", "ceramica quarry colorado antideslizante ladrillo palmeta"],
  ["pintura", "esmalte latex color"],
  ["pintura_blanco_invierno", "crema marfil hueso"],
  ["pintura_gris_grafito", "oscuro"],
  ["pvc", "plastico lavable"],
  ["epoxico", "resina epoxi continuo"],
  ["hormigon", "concreto cemento radier gris"],
  ["cielo_americano", "modular registrable placa"],
  ["cielo_yeso", "volcanita pintura"],
  ["acero_inoxidable", "inox"],
  ["acero_galvanizado", "zinc lata ducto"],
  ["acero_oscuro", "negro"],
  ["fierro", "hierro negro"],
  ["roble", "clara"],
  ["granito", "marmol"],
  ["terrazo", "baldosa"],
  ["vidrio", "cristal"],
  ["goma", "caucho"],
];

const STOP_WORDS = new Set(
  "de del la el los las un una con en para y a al por que quiero ponga ponle poner pon cambie mm cm metros".split(
    " ",
  ),
);

const tokens = (text: string): string[] =>
  text
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .toLowerCase()
    .replace(/(\d)[.,](\d)/g, "$1_$2")
    .replace(/([\d_]+)\s*(?:cm|mm)?\s*(?:x|×|por)\s*(?=\d)/g, "$1x")
    // "hasta dos metros diez" is a height, not a finish.
    .replace(/\bhasta\b.*$/, "")
    .split(/[^a-z0-9_]+/)
    .filter((word) => word !== "" && !STOP_WORDS.has(word))
    .map(stem);

/** Drops gender and number: blanca, blanco and blancos are the same colour. */
const stem = (word: string): string =>
  /\d/.test(word) || word.length <= 3 ? word : word.replace(/s$/, "").replace(/[aoe]$/, "");

function matches(query: string, word: string): number {
  if (query === word) return 1;
  if (/\d/.test(query)) return query.split("x").reverse().join("x") === word ? 0.9 : 0;
  if (query.length >= 4 && word.startsWith(query)) return 0.8;
  if (query.length >= 5 && word.length >= 5 && oneTypo(query, word)) return 0.7;
  return 0;
}

/** At most one letter added, missing or changed. */
function oneTypo(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  const [ra, rb] = [a.slice(i), b.slice(i)];
  return ra.slice(1) === rb.slice(1) || ra.slice(1) === rb || ra === rb.slice(1);
}

const INDEX = LIST.filter((m) => m.key !== "sin_definir").map((m) => ({
  key: m.key,
  name: tokens(m.name),
  other: tokens(
    [
      GROUP_WORDS[m.group],
      ...ALIASES.filter(([prefix]) => m.key.startsWith(prefix)).map(([, words]) => words),
    ].join(" "),
  ),
}));

/** Keys that fit what the person said or typed, best first. Empty when nothing fits. */
export const findMaterials = (text: string): string[] => rankMaterials(text).map((m) => m.key);

/** The same with how well each one fits: two with the same score are a question for the person. */
export function rankMaterials(text: string): { key: string; score: number }[] {
  const query = tokens(text);
  const best = (words: readonly string[], q: string): number =>
    words.reduce((top, word) => Math.max(top, matches(q, word)), 0);
  const scored = INDEX.map(({ key, name, other }) => ({
    key,
    score: query.reduce((sum, q) => sum + Math.max(3 * best(name, q), 2 * best(other, q)), 0),
  }));
  const top = Math.max(0, ...scored.map((s) => s.score));
  return scored.filter((s) => s.score > 0 && s.score > top / 2).sort((a, b) => b.score - a.score);
}
