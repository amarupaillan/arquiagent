import type { ServiceKind } from "@arquiagent/ops-schema";
import { SERVICE_KINDS, SERVICES } from "@arquiagent/plan-core";

import { colourName, findColour, lightnessOf, mixed, rgbOf, toned } from "./colours.ts";
import { type Laying, tileRepeat } from "./patterns.ts";
import type { Finish, Material } from "./scene.ts";

/**
 * Finishes a kitchen designer really specifies in Chile. Every drawing is ours (patterns.ts), so
 * there is no licence to track.
 *
 * A material is a FAMILY: "porcelanato". The colour, the size of the tile, the joint and the way it
 * is laid are free (`Finish`), and everything else in the drawing, like the joint or the veins,
 * comes from that colour. `Material.color` is the average of the drawing: use it alone when there is
 * no texture, never multiplied by it.
 *
 * Bare metals have `metalness` 1 and as colour the light they give back, measured, in sRGB. The rest
 * stays under 0.93, so that light still shows on whites.
 */
type Params = Readonly<Record<string, number | string>>;
type Use = "floor" | "wall" | "ceiling" | "piece";
type Shine = Pick<
  Material,
  "opacity" | "clearcoat" | "clearcoat_roughness" | "anisotropy" | "transmission" | "ior"
>;
interface Admits {
  readonly color: boolean;
  readonly tile: boolean;
  readonly joint: boolean;
  readonly laying: boolean;
}

interface Family {
  readonly id: string;
  /** In Spanish. The colour goes after it when it can be chosen. */
  readonly noun: string;
  readonly feminine?: true;
  readonly group: Material["group"];
  readonly use: readonly Use[];
  /** Other words people use for it, already in the catalogue for the AI. */
  readonly words: string;
  /** Words that tell it from its plain sister. Until one is said, the sister goes first. */
  readonly special?: string;
  /** Words of colour that are part of what it is: "granito negro". */
  readonly tones?: string;
  readonly hex: string;
  readonly rough: number;
  readonly metal?: true;
  readonly shine?: Shine;
  readonly admits?: Partial<Admits>;
  /** Its name does not say the colour until somebody chooses one: wood is the colour of wood. */
  readonly quiet?: true;
  /** Without tiles: a slab, a paint, a sheet. */
  readonly sheet?: readonly [pattern: string, w: number, h: number];
  /** What both the sheet and the face of a tile are told. */
  readonly drawing?: (hex: string) => Params;
  /** Tiles by default. A family with `sheet` and no tile only has them when they are chosen. */
  readonly tile?: { readonly w: number; readonly h: number };
  readonly face?: string;
  readonly joint?: number;
  readonly jointHex?: string;
  readonly laying?: Laying;
  /** Boards start where they fall. */
  readonly free?: true;
  /** How each tile differs from the next, and its edge. */
  readonly piece?: Params;
}

const ALL: Admits = { color: true, tile: true, joint: true, laying: true };
const NONE: Admits = { color: false, tile: false, joint: false, laying: false };
const COLOUR: Admits = { ...NONE, color: true };

const FLOOR_WALL: readonly Use[] = ["floor", "wall"];
const PIECE: readonly Use[] = ["piece"];
const WALL_PIECE: readonly Use[] = ["wall", "piece"];

/** Copper, brass and the like: worn by use, never a flat colour. */
const POLISH: Family["sheet"] = ["polish", 1200, 1200];

const wood = (
  id: string,
  noun: string,
  hex: string,
  rings: number,
  words: string,
  tones?: string,
): Family => ({
  id,
  noun,
  feminine: true,
  group: "wood",
  use: ["piece", "wall", "floor"],
  words,
  ...(tones ? { tones } : {}),
  hex,
  rough: 0.52,
  quiet: true,
  sheet: ["wood", 600, 1200],
  drawing: (c) => ({ dark: toned(c, -0.145, 0.95), rings }),
  joint: 0.8,
  jointHex: toned(hex, -0.3),
  laying: "brick",
  free: true,
  piece: { vary: 0.09, edge: 2 },
});

const LIST: readonly Family[] = [
  // Paint
  {
    id: "pintura",
    noun: "Pintura",
    feminine: true,
    group: "wall",
    use: ["wall", "ceiling", "piece"],
    words: "latex esmalte al agua mate color pintado",
    hex: "#e9e8e4",
    rough: 0.85,
    admits: COLOUR,
    sheet: ["plaster", 600, 600],
  },
  {
    id: "pintura-satinada",
    noun: "Pintura satinada",
    feminine: true,
    group: "wall",
    use: ["wall", "ceiling", "piece"],
    words: "esmalte sintetico oleo semibrillo brillante lavable",
    special: "satinada semibrillo brillante oleo esmalte lavable",
    hex: "#e9e8e4",
    rough: 0.36,
    admits: COLOUR,
    sheet: ["plaster", 600, 600],
    drawing: () => ({ depth: 0.05, vary: 0.006 }),
  },
  // Tiles
  {
    id: "porcelanato",
    noun: "Porcelanato",
    group: "floor",
    use: FLOOR_WALL,
    words: "ceramica baldosa palmeta gres porcelanico mate",
    hex: "#9a9a97",
    rough: 0.45,
    tile: { w: 600, h: 600 },
    joint: 3,
    piece: { vary: 0.022, mottle: 0.045, speckle: 0.012 },
  },
  {
    id: "porcelanato-pulido",
    noun: "Porcelanato pulido",
    group: "floor",
    use: FLOOR_WALL,
    words: "ceramica palmeta brillante espejo rectificado",
    special: "pulido brillante espejo",
    hex: "#cfcbc3",
    rough: 0.16,
    shine: { clearcoat: 0.6, clearcoat_roughness: 0.04 },
    tile: { w: 600, h: 600 },
    joint: 1.5,
    piece: { vary: 0.015, mottle: 0.025, edge: 0.8 },
  },
  {
    id: "porcelanato-madera",
    noun: "Porcelanato símil madera",
    group: "floor",
    use: FLOOR_WALL,
    words: "ceramica tabla tipo madera imitacion",
    special: "simil tabla imitacion",
    hex: "#a5835f",
    rough: 0.5,
    quiet: true,
    tile: { w: 200, h: 1200 },
    face: "wood",
    drawing: (c) => ({ dark: toned(c, -0.14, 0.9), rings: 8 }),
    joint: 2,
    jointHex: "#6d5a48",
    laying: "brick",
    piece: { vary: 0.08 },
  },
  {
    id: "ceramica",
    noun: "Cerámica",
    feminine: true,
    group: "wall",
    use: FLOOR_WALL,
    words: "azulejo baldosa palmeta esmaltada",
    hex: "#e6e7e4",
    rough: 0.18,
    tile: { w: 200, h: 200 },
    joint: 3,
    jointHex: "#b9b8b2",
    drawing: () => ({ wave: 0.12 }),
    piece: { vary: 0.012 },
  },
  {
    id: "azulejo-metro",
    noun: "Azulejo metro",
    group: "wall",
    use: ["wall"],
    words: "ceramica subway biselado palmeta metro",
    hex: "#e4e4df",
    rough: 0.12,
    tile: { w: 150, h: 75 },
    joint: 2.5,
    jointHex: "#a9a7a0",
    laying: "brick",
    drawing: () => ({ wave: 0.2 }),
    piece: { vary: 0.02, edge: 6 },
  },
  {
    id: "mosaico",
    noun: "Mosaico",
    group: "wall",
    use: FLOOR_WALL,
    words: "venecita mosaiquillo malla vitreo ceramica",
    hex: "#8fa6a8",
    rough: 0.14,
    tile: { w: 25, h: 25 },
    joint: 1.5,
    drawing: () => ({ wave: 0.1 }),
    piece: { vary: 0.13, edge: 1.2 },
  },
  {
    id: "gres",
    noun: "Gres",
    group: "floor",
    use: FLOOR_WALL,
    words: "ceramica quarry colorado antideslizante ladrillo palmeta baldosa rustico",
    hex: "#8a4532",
    rough: 0.7,
    tile: { w: 200, h: 200 },
    joint: 7,
    jointHex: "#766d65",
    piece: { vary: 0.09, mottle: 0.12, speckle: 0.09 },
  },
  {
    id: "baldosa",
    noun: "Baldosa de cemento",
    feminine: true,
    group: "floor",
    use: FLOOR_WALL,
    words: "hidraulica microvibrada palmeta calcareo",
    hex: "#a7a49c",
    rough: 0.62,
    tile: { w: 200, h: 200 },
    face: "concrete",
    joint: 2,
    piece: { vary: 0.05 },
  },
  // Continuous floors
  {
    id: "epoxico",
    noun: "Epóxico",
    group: "floor",
    use: FLOOR_WALL,
    words: "resina epoxi epoxica autonivelante continuo liso poliuretano sin juntas",
    hex: "#8b9194",
    rough: 0.3,
    shine: { clearcoat: 0.7, clearcoat_roughness: 0.1 },
    admits: COLOUR,
    sheet: ["flake", 1200, 1200],
    drawing: () => ({ density: 0 }),
  },
  {
    id: "epoxico-flakes",
    noun: "Epóxico con flakes",
    group: "floor",
    use: ["floor"],
    words: "resina epoxi epoxica escamas chips continuo",
    special: "flakes escamas chips",
    hex: "#8b9194",
    rough: 0.28,
    shine: { clearcoat: 0.6, clearcoat_roughness: 0.1 },
    admits: COLOUR,
    sheet: ["flake", 800, 800],
    drawing: (c) => ({ size: 5, density: 0.2, light: toned(c, 0.17), dark: toned(c, -0.19, 0.75) }),
  },
  {
    id: "microcemento",
    noun: "Microcemento",
    group: "floor",
    use: ["floor", "wall", "piece"],
    words: "cemento alisado llana continuo sin juntas",
    hex: "#a39e95",
    rough: 0.5,
    admits: COLOUR,
    sheet: ["trowel", 2400, 2400],
  },
  {
    id: "hormigon-afinado",
    noun: "Hormigón afinado",
    group: "floor",
    use: ["floor", "wall", "ceiling", "piece"],
    words: "concreto cemento radier pulido a la vista",
    hex: "#9b9994",
    rough: 0.75,
    admits: COLOUR,
    quiet: true,
    sheet: ["concrete", 2000, 2000],
  },
  {
    id: "vinilico",
    noun: "Vinílico en rollo",
    group: "floor",
    use: FLOOR_WALL,
    words: "vinilo pvc linoleo sanitario hospitalario clinico",
    hex: "#a3a8a8",
    rough: 0.48,
    admits: COLOUR,
    sheet: ["flake", 600, 600],
    drawing: (c) => ({ size: 3.4, density: 0.7, light: toned(c, 0.045), dark: toned(c, -0.05) }),
  },
  {
    id: "vinilico-tabla",
    noun: "Vinílico en tablas",
    group: "floor",
    use: FLOOR_WALL,
    words: "vinilo flexit spc lvt madera click",
    special: "tabla flexit spc lvt click",
    hex: "#a88c6c",
    rough: 0.46,
    quiet: true,
    tile: { w: 180, h: 1220 },
    face: "wood",
    drawing: (c) => ({ dark: toned(c, -0.12, 0.9), rings: 9 }),
    joint: 0.8,
    jointHex: "#5d4c3a",
    laying: "brick",
    free: true,
    piece: { vary: 0.07, edge: 1.5 },
  },
  {
    id: "piso-flotante",
    noun: "Piso flotante",
    group: "floor",
    use: ["floor"],
    words: "laminado madera parquet tabla hdf",
    special: "flotante parquet",
    hex: "#b08f68",
    rough: 0.42,
    quiet: true,
    tile: { w: 190, h: 1200 },
    face: "wood",
    drawing: (c) => ({ dark: toned(c, -0.14, 0.95), rings: 10 }),
    joint: 0.6,
    jointHex: "#5b452f",
    laying: "brick",
    free: true,
    piece: { vary: 0.08, edge: 1.5 },
  },
  {
    id: "goma-antideslizante",
    noun: "Goma antideslizante",
    feminine: true,
    group: "floor",
    use: ["floor"],
    words: "caucho estoperol botones moneda",
    special: "antideslizante estoperol boton moneda",
    hex: "#3a3b3d",
    rough: 0.72,
    admits: COLOUR,
    sheet: ["studs", 512, 512],
  },
  {
    id: "aluminio-diamantado",
    noun: "Aluminio diamantado",
    group: "floor",
    use: ["floor", "wall", "piece"],
    words: "plancha diamantada antideslizante camara fria",
    special: "diamantado plancha antideslizante",
    hex: "#cfd1d2",
    rough: 0.3,
    metal: true,
    admits: NONE,
    sheet: ["tread", 400, 400],
    drawing: () => ({ amount: 0.05 }),
  },
  // Walls and ceilings
  {
    id: "pvc-sanitario",
    noun: "Panel PVC sanitario",
    group: "wall",
    use: ["wall", "ceiling"],
    words: "plastico lavable palmeta tabla",
    hex: "#e7eaea",
    rough: 0.3,
    admits: COLOUR,
    sheet: ["tile", 1000, 1000],
    drawing: (c) => ({ tile_w: 250, tile_h: 0, joint: 3, joint_color: jointOf(c), vary: 0 }),
  },
  {
    id: "yeso-carton",
    noun: "Yeso cartón",
    group: "ceiling",
    use: ["ceiling", "wall"],
    words: "volcanita cielo falso pintura placa",
    hex: "#ebeae7",
    rough: 0.85,
    admits: COLOUR,
    quiet: true,
    sheet: ["plaster", 600, 600],
  },
  {
    id: "cielo-americano",
    noun: "Cielo americano",
    group: "ceiling",
    use: ["ceiling"],
    words: "modular registrable placa fibra mineral",
    hex: "#dfdfda",
    rough: 0.95,
    admits: { ...NONE, color: true, tile: true },
    tile: { w: 600, h: 600 },
  },
  // Stones
  {
    id: "terrazo",
    noun: "Terrazo",
    group: "stone",
    use: ["floor", "wall", "piece"],
    words: "baldosa granito lavado",
    hex: "#c9c5bc",
    rough: 0.3,
    sheet: ["terrazzo", 600, 600],
    drawing: (c) => ({
      size: 22,
      ground: toned(c, 0.05),
      chips: chipsOf(c),
    }),
    joint: 2,
    piece: { vary: 0.01, edge: 0.8 },
  },
  {
    id: "marmol-blanco",
    noun: "Mármol",
    group: "stone",
    use: ["piece", "wall", "floor"],
    words: "carrara calacatta vetas",
    tones: "blanco",
    hex: "#dbdbd8",
    rough: 0.14,
    sheet: ["marble", 2400, 2400],
    drawing: (c) => ({ vein: veinOf(c) }),
    joint: 1.5,
    piece: { vary: 0.012, edge: 0.8 },
  },
  {
    id: "granito-gris",
    noun: "Granito",
    group: "stone",
    use: ["piece", "wall", "floor"],
    words: "marmol natural",
    tones: "gris",
    hex: "#8f8d8b",
    rough: 0.2,
    sheet: ["granite", 400, 400],
    drawing: (c) => ({ size: 3.6, light: toned(c, 0.19), dark: toned(c, -0.25) }),
    joint: 1.5,
    piece: { vary: 0.02, edge: 0.8 },
  },
  {
    id: "granito-negro",
    noun: "Granito",
    group: "stone",
    use: ["piece", "wall", "floor"],
    words: "absoluto marmol natural",
    special: "negro",
    tones: "negro oscuro",
    hex: "#2b2c2f",
    rough: 0.12,
    sheet: ["granite", 400, 400],
    drawing: (c) => ({ size: 3, light: toned(c, 0.18), dark: toned(c, -0.1) }),
    joint: 1.5,
    piece: { vary: 0.02, edge: 0.8 },
  },
  {
    id: "cuarzo-blanco",
    noun: "Cuarzo",
    group: "stone",
    use: ["piece", "wall"],
    words: "silestone compuesto superficie",
    tones: "blanco",
    hex: "#dedddb",
    rough: 0.22,
    sheet: ["granite", 400, 400],
    drawing: (c) => ({ size: 2.2, light: toned(c, 0.015), dark: toned(c, -0.035) }),
    joint: 1.5,
    piece: { vary: 0.005, edge: 0.8 },
  },
  {
    id: "piedra-sinterizada-negra",
    noun: "Piedra sinterizada",
    feminine: true,
    group: "stone",
    use: ["piece", "wall", "floor"],
    words: "dekton neolith porcelanico gran formato",
    tones: "negra oscura",
    hex: "#2f3032",
    rough: 0.42,
    sheet: ["marble", 2400, 2400],
    drawing: (c) => ({ vein: veinOf(c), strength: 0.3 }),
    joint: 1.5,
    piece: { vary: 0.01, edge: 0.8 },
  },
  // Metals
  {
    id: "acero-inox-304",
    noun: "Acero inoxidable 304 satinado",
    group: "metal",
    use: WALL_PIECE,
    words: "inox cepillado quirurgico 316 430",
    hex: "#c4c5c5",
    rough: 0.32,
    metal: true,
    shine: { anisotropy: 0.55 },
    admits: NONE,
    sheet: ["brushed", 600, 600],
    drawing: () => ({ amount: 0.1 }),
  },
  {
    id: "acero-inox-pulido",
    noun: "Acero inoxidable pulido",
    group: "metal",
    use: WALL_PIECE,
    words: "inox espejo brillante",
    special: "pulido espejo brillante",
    hex: "#c8c9c9",
    rough: 0.09,
    metal: true,
    admits: NONE,
    sheet: POLISH,
    drawing: () => ({ amount: 0.02 }),
  },
  {
    id: "acero-galvanizado",
    noun: "Acero galvanizado",
    group: "metal",
    use: WALL_PIECE,
    words: "zinc lata ducto zincalum",
    hex: "#b0b6b9",
    rough: 0.45,
    metal: true,
    admits: NONE,
    sheet: ["spangle", 300, 300],
    drawing: () => ({ size: 11, amount: 0.1 }),
  },
  {
    id: "acero-negro",
    noun: "Acero negro",
    group: "metal",
    use: WALL_PIECE,
    words: "oscuro inox titanio",
    tones: "negro oscuro",
    hex: "#4a4c4e",
    rough: 0.4,
    metal: true,
    shine: { anisotropy: 0.45 },
    admits: NONE,
    sheet: ["brushed", 600, 600],
    drawing: () => ({ amount: 0.1 }),
  },
  {
    id: "cobre",
    noun: "Cobre",
    group: "metal",
    use: WALL_PIECE,
    words: "cobrizo rojizo pulido",
    hex: "#f7bfa6",
    rough: 0.2,
    metal: true,
    admits: NONE,
    sheet: POLISH,
    drawing: () => ({ amount: 0.045, tint: 0.05 }),
  },
  {
    id: "cobre-envejecido",
    noun: "Cobre envejecido",
    group: "metal",
    use: WALL_PIECE,
    words: "oxidado patina verdin antiguo",
    special: "envejecido oxidado patina verdin antiguo",
    hex: "#94694f",
    rough: 0.46,
    metal: true,
    admits: NONE,
    sheet: ["patina", 2000, 2000],
    drawing: () => ({ dark: "#55352a", bright: "#d9976f", salt: "#7fa595", green: 0.08 }),
  },
  {
    id: "cobre-martillado",
    noun: "Cobre martillado",
    group: "metal",
    use: WALL_PIECE,
    words: "batido artesanal lavamanos",
    special: "martillado batido artesanal",
    hex: "#eab094",
    rough: 0.24,
    metal: true,
    admits: NONE,
    sheet: ["hammered", 400, 400],
    drawing: () => ({ amount: 0.06, tint: 0.08, size: 16 }),
  },
  {
    id: "laton",
    noun: "Latón",
    group: "metal",
    use: PIECE,
    words: "dorado oro bronce pulido",
    hex: "#ecd59a",
    rough: 0.2,
    metal: true,
    admits: NONE,
    sheet: POLISH,
    drawing: () => ({ amount: 0.045, tint: 0.04 }),
  },
  {
    id: "laton-envejecido",
    noun: "Latón envejecido",
    group: "metal",
    use: PIECE,
    words: "antiguo oro viejo patina",
    special: "envejecido antiguo viejo patina",
    hex: "#a08452",
    rough: 0.42,
    metal: true,
    admits: NONE,
    sheet: ["patina", 2000, 2000],
    drawing: () => ({ dark: "#5a4526", bright: "#dfc383", green: 0 }),
  },
  {
    id: "bronce",
    noun: "Bronce",
    group: "metal",
    use: PIECE,
    words: "estatuario",
    hex: "#c39a72",
    rough: 0.32,
    metal: true,
    admits: NONE,
    sheet: POLISH,
    drawing: () => ({ amount: 0.07, tint: 0.07 }),
  },
  {
    id: "aluminio",
    noun: "Aluminio",
    group: "metal",
    use: WALL_PIECE,
    words: "anodizado natural mate",
    hex: "#d9dbdc",
    rough: 0.36,
    metal: true,
    admits: NONE,
    sheet: POLISH,
    drawing: () => ({ amount: 0.035 }),
  },
  {
    id: "aluminio-blanco",
    noun: "Aluminio blanco",
    group: "metal",
    use: PIECE,
    words: "lacado pintado",
    special: "blanco lacado",
    tones: "blanco",
    hex: "#e2e3e2",
    rough: 0.4,
    admits: NONE,
  },
  {
    id: "aluminio-negro",
    noun: "Aluminio negro",
    group: "metal",
    use: PIECE,
    words: "lacado pintado",
    special: "negro lacado",
    tones: "negro",
    hex: "#26282a",
    rough: 0.45,
    admits: NONE,
  },
  {
    id: "fierro-fundido",
    noun: "Fierro fundido",
    group: "metal",
    use: PIECE,
    words: "hierro negro quemador parrilla",
    hex: "#2b2b2c",
    rough: 0.7,
    admits: NONE,
    sheet: ["plaster", 150, 150],
    drawing: () => ({ depth: 0.15, vary: 0.12 }),
  },
  {
    id: "pintura-electrostatica",
    noun: "Pintura electrostática",
    feminine: true,
    group: "metal",
    use: PIECE,
    words: "metal pintado al horno polvo",
    special: "electrostatica horno polvo",
    hex: "#3a3e42",
    rough: 0.44,
    admits: COLOUR,
    sheet: ["plaster", 150, 150],
    drawing: () => ({ depth: 0.05, vary: 0.01 }),
  },
  // Woods and boards
  wood("roble", "Madera de roble", "#b3946c", 9, "clara encina enchape", "claro"),
  wood("nogal", "Madera de nogal", "#5d4130", 11, "oscura enchape", "oscuro"),
  wood("pino", "Madera de pino", "#cdb38c", 6, "clara oregon insigne", "claro"),
  wood("lenga", "Madera de lenga", "#a67f62", 12, "nativa rojiza coigue rauli"),
  {
    ...wood("terciado", "Terciado", "#cdae82", 4, "madera multilaminado contrachapado placa"),
    feminine: undefined,
    rough: 0.62,
  } as Family,
  {
    id: "laminado",
    noun: "Laminado",
    group: "other",
    use: WALL_PIECE,
    words: "formica hpl postformado cubierta",
    hex: "#dcdad4",
    rough: 0.38,
    admits: COLOUR,
    sheet: ["plaster", 150, 150],
    drawing: () => ({ depth: 0.03, vary: 0.006 }),
  },
  {
    id: "laminado-brillante",
    noun: "Laminado brillante",
    group: "other",
    use: WALL_PIECE,
    words: "formica alto brillo gloss acrilico",
    special: "brillante brillo gloss",
    hex: "#dcdad4",
    rough: 0.3,
    shine: { clearcoat: 1, clearcoat_roughness: 0.05 },
    admits: COLOUR,
  },
  {
    id: "melamina",
    noun: "Melamina",
    feminine: true,
    group: "other",
    use: PIECE,
    words: "tablero mueble mdf masisa",
    hex: "#dedcd6",
    rough: 0.52,
    admits: COLOUR,
    sheet: ["plaster", 150, 150],
    drawing: () => ({ depth: 0.05, vary: 0.012 }),
  },
  // Glass and others
  {
    id: "vidrio",
    noun: "Vidrio transparente",
    group: "glass",
    use: WALL_PIECE,
    words: "cristal templado incoloro",
    hex: "#dbe8e5",
    rough: 0.03,
    shine: { opacity: 0.22 },
    admits: NONE,
  },
  {
    id: "vidrio-esmerilado",
    noun: "Vidrio esmerilado",
    group: "glass",
    use: WALL_PIECE,
    words: "cristal empavonado arenado opaco",
    special: "esmerilado empavonado arenado opaco",
    hex: "#dfe8e6",
    rough: 0.55,
    shine: { opacity: 0.72, transmission: 0.95, ior: 1.5 },
    admits: NONE,
  },
  {
    id: "vidrio-templado-gris",
    noun: "Vidrio templado gris",
    group: "glass",
    use: WALL_PIECE,
    words: "cristal ahumado polarizado",
    special: "gris ahumado polarizado",
    tones: "gris",
    hex: "#6d7476",
    rough: 0.03,
    shine: { opacity: 0.5, transmission: 0.95, ior: 1.5 },
    admits: NONE,
  },
  {
    id: "acrilico",
    noun: "Acrílico",
    group: "glass",
    use: PIECE,
    words: "plexiglas policarbonato translucido",
    hex: "#e4e8e8",
    rough: 0.08,
    quiet: true,
    shine: { opacity: 0.4, transmission: 0.92, ior: 1.49 },
    admits: COLOUR,
  },
  {
    id: "esmalte-blanco",
    noun: "Esmalte blanco de artefacto",
    group: "other",
    use: PIECE,
    words: "loza porcelana enlozado sanitario",
    tones: "blanco",
    hex: "#e8e9e9",
    rough: 0.22,
    admits: NONE,
  },
  {
    id: "puerta-blanca",
    noun: "Puerta lisa",
    feminine: true,
    group: "other",
    use: PIECE,
    words: "placarol enchapada",
    tones: "blanca",
    hex: "#dedcd6",
    rough: 0.5,
    admits: COLOUR,
  },
  {
    id: "goma-negra",
    noun: "Goma negra",
    group: "other",
    use: PIECE,
    words: "caucho burlete",
    tones: "negra",
    hex: "#222223",
    rough: 0.9,
    admits: NONE,
    sheet: ["plaster", 150, 150],
    drawing: () => ({ depth: 0.1, vary: 0.08 }),
  },
  {
    id: "sin-definir",
    noun: "Sin definir",
    group: "other",
    use: PIECE,
    words: "",
    hex: "#bdbab4",
    rough: 0.8,
    admits: NONE,
  },
];

const FAMILIES: ReadonlyMap<string, Family> = new Map(LIST.map((f) => [f.id, f]));

/**
 * The ids of before, when each size and colour was a material of its own. Finishes were saved with
 * them, so they mean for ever what they meant.
 */
export const LEGACY: Readonly<Record<string, Finish>> = {
  ceramica_blanca_20x20: { material: "ceramica" },
  ceramica_blanca_30x60: {
    material: "ceramica",
    color: "#e8e8e5",
    tile: { w: 300, h: 600 },
    joint: { mm: 2.5, color: "#9b9a95" },
  },
  ceramica_gris_30x60: {
    material: "ceramica",
    color: "#a9aaa8",
    tile: { w: 300, h: 600 },
    joint: { mm: 2.5 },
  },
  azulejo_metro_blanco: { material: "azulejo-metro" },
  azulejo_metro_verde: { material: "azulejo-metro", color: "#2f5a4a", joint: { color: "#9b9a92" } },
  pintura_blanca: { material: "pintura" },
  pintura_blanco_invierno: { material: "pintura", color: "#e3dccb" },
  pintura_gris_claro: { material: "pintura", color: "#c3c5c4" },
  pintura_gris_grafito: { material: "pintura", color: "#55595b" },
  pvc_sanitario_blanco: { material: "pvc-sanitario" },
  porcelanato_gris_60x60: { material: "porcelanato" },
  porcelanato_beige_60x60: { material: "porcelanato", color: "#c4b8a3" },
  gres_rojo_20x20: { material: "gres" },
  epoxico_gris: { material: "epoxico-flakes" },
  epoxico_rojo: { material: "epoxico-flakes", color: "#8c3a31" },
  hormigon_afinado: { material: "hormigon-afinado" },
  cielo_americano_60x60: { material: "cielo-americano" },
  cielo_yeso_carton: { material: "yeso-carton" },
  acero_inoxidable: { material: "acero-inox-304" },
  acero_galvanizado: { material: "acero-galvanizado" },
  acero_oscuro: { material: "acero-negro" },
  aluminio_blanco: { material: "aluminio-blanco" },
  aluminio_negro: { material: "aluminio-negro" },
  fierro_fundido: { material: "fierro-fundido" },
  roble: { material: "roble" },
  madera_oscura: { material: "nogal" },
  granito_gris: { material: "granito-gris" },
  granito_negro: { material: "granito-negro" },
  terrazo_blanco: { material: "terrazo" },
  vidrio: { material: "vidrio" },
  esmalte_blanco: { material: "esmalte-blanco" },
  puerta_blanca: { material: "puerta-blanca" },
  goma_negra: { material: "goma-negra" },
  sin_definir: { material: "sin-definir" },
};

/** Look of the marks of a service: the layers of the model are switched by it. */
export function serviceLook(kind: ServiceKind): string {
  return `service_${kind}`;
}

/** Colour of the marks of each service. They are signs, not finishes: they are not in the catalogue. */
const MARKS: ReadonlyMap<string, Material> = new Map(
  SERVICE_KINDS.map((kind) => {
    const key = `marca_${kind}`;
    const { name, color } = SERVICES[kind];
    return [
      key,
      {
        key,
        name: `Marca de ${name}`,
        group: "other",
        color: rgbOf(color),
        metalness: 0,
        roughness: 0.6,
        licence: "own",
      },
    ];
  }),
);

/** What each piece looks like until somebody chooses. Plain on purpose: it promises nothing. */
export const DEFAULT_LOOKS: Readonly<Record<string, string>> = {
  wall: "pintura",
  floor: "hormigon-afinado",
  ceiling: "yeso-carton",
  soffit: "pintura",
  steel: "acero-inox-304",
  steel_dark: "acero-negro",
  glass: "vidrio",
  door: "puerta-blanca",
  window_frame: "aluminio-blanco",
  column: "pintura",
  duct: "acero-galvanizado",
  counter: "acero-inox-304",
  rubber: "goma-negra",
  burner: "fierro-fundido",
  white_appliance: "esmalte-blanco",
  lamp: "aluminio-blanco",
  lamp_dark: "aluminio-negro",
  // The ones who draw it make it shine.
  lamp_glow: "esmalte-blanco",
  unknown: "sin-definir",
  ...Object.fromEntries(SERVICE_KINDS.map((kind) => [serviceLook(kind), `marca_${kind}`])),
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

// ---------------------------------------------------------------------------------------------
// From a finish to its material.

const legacyOf = (id: string): Finish | undefined =>
  Object.hasOwn(LEGACY, id) ? LEGACY[id] : undefined;
const familyOf = (id: string): Family | undefined => FAMILIES.get(legacyOf(id)?.material ?? id);

const admitted = (family: Family): Admits => ({ ...ALL, ...family.admits });

/** What can be chosen of a material. Nothing, of one that does not exist. */
export function admits(id: string): Admits {
  const family = familyOf(id);
  return family ? admitted(family) : NONE;
}

/** Mortar is darker than a light tile and lighter than a dark one, and greyer than both. */
const jointOf = (hex: string): string =>
  lightnessOf(hex) > 0.5 ? toned(hex, -0.155, 0.75) : toned(hex, 0.17, 0.5);
/** Chips of terrazzo, around its colour: stone greys, a sand, a white and a clay. */
const chipsOf = (hex: string): string =>
  [
    toned(hex, -0.19, 0.6),
    toned(hex, -0.1, 3),
    toned(hex, -0.34, 0.4),
    toned(hex, 0.13, 0.5),
    mixed(toned(hex, -0.21), "#a7603f", 0.6),
  ].join(",");
const veinOf = (hex: string): string =>
  lightnessOf(hex) > 0.5 ? toned(hex, -0.3, 1.3) : toned(hex, 0.45, 0.6);

/**
 * The same finish with the id of today and only what that material admits. What an old id meant
 * (its colour, its size, its joint) stays, unless the finish says another thing.
 */
export function normalFinish(finish: Finish): Finish {
  const family = familyOf(finish.material);
  if (!family) return finish;
  const old = legacyOf(finish.material);
  const can = admitted(family);
  const color = finish.color ?? old?.color;
  const tile = finish.tile ?? old?.tile;
  const mm = finish.joint?.mm ?? old?.joint?.mm;
  // The joint of an old id was chosen for the colour it had.
  const jointColor = finish.joint?.color ?? (finish.color ? undefined : old?.joint?.color);
  const laying = finish.laying ?? old?.laying;
  return {
    material: family.id,
    ...(can.color && color ? { color } : {}),
    ...(can.tile && tile ? { tile } : {}),
    ...(can.joint && (mm !== undefined || jointColor)
      ? {
          joint: {
            ...(mm === undefined ? {} : { mm }),
            ...(jointColor ? { color: jointColor } : {}),
          },
        }
      : {}),
    ...(can.laying && laying ? { laying } : {}),
    ...(finish.rotation === undefined ? {} : { rotation: finish.rotation }),
    ...(finish.up_to_z === undefined ? {} : { up_to_z: finish.up_to_z }),
  };
}

/** What is drawn: everything chosen or by default, and the mark of each thing that is not default. */
function chosen(family: Family, finish: Finish) {
  const hex = finish.color ?? family.hex;
  const tile = finish.tile ?? family.tile;
  const laying = finish.laying ?? family.laying ?? "grid";
  const mm = finish.joint?.mm ?? family.joint ?? 2;
  const plainJoint = hex === family.hex && family.jointHex ? family.jointHex : jointOf(hex);
  const jointHex = finish.joint?.color ?? plainJoint;
  const marks: string[] = [];
  if (hex !== family.hex) marks.push(hex.slice(1));
  if (tile) {
    if (tile.w !== family.tile?.w || tile.h !== family.tile.h) marks.push(`${tile.w}x${tile.h}`);
    if (mm !== (family.joint ?? 2)) marks.push(`j${mm}`);
    if (jointHex !== plainJoint) marks.push(`c${jointHex.slice(1)}`);
    if (laying !== (family.laying ?? "grid")) marks.push(laying);
  }
  return { hex, tile, laying, mm, jointHex, marks };
}

function textureOf(
  family: Family,
  { hex, tile, laying, mm, jointHex }: ReturnType<typeof chosen>,
): Material["texture"] {
  const drawing = family.drawing?.(hex) ?? {};
  if (!tile) {
    if (!family.sheet) return undefined;
    const [pattern, w, h] = family.sheet;
    return { pattern, tile_mm: { w, h }, params: drawing };
  }
  if (family.id === "cielo-americano") {
    const { tile_mm } = tileRepeat(tile, "grid");
    return {
      pattern: "acoustic",
      tile_mm,
      params: { tile_w: tile.w, tile_h: tile.h, bar: 24, bar_color: toned(hex, 0.025) },
    };
  }
  const { tile_mm, params } = tileRepeat(tile, laying, family.free === true);
  const face = family.face ?? family.sheet?.[0] ?? "body";
  return {
    pattern: "tile",
    tile_mm,
    params: { face, ...drawing, ...family.piece, ...params, joint: mm, joint_color: jointHex },
  };
}

function build(family: Family, finish: Finish): Material {
  const what = chosen(family, finish);
  const texture = textureOf(family, what);
  const most = family.metal ? 1 : 0.93;
  const [r, g, b] = rgbOf(what.hex).map((c) => Math.min(most, c)) as [number, number, number];
  return {
    key: [family.id, ...what.marks].join("|"),
    name: nameOf(family, finish),
    group: family.group,
    color: [r, g, b],
    metalness: family.metal ? 1 : 0,
    roughness: family.rough,
    ...family.shine,
    ...(texture ? { texture } : {}),
    licence: "own",
  };
}

/**
 * The material of a finish, with its colour, its tiles and its joint. `key` is the same for the same
 * look and another for any other. Turning it or stopping it at a height does not make another one.
 */
export function finishMaterial(finish: Finish): Material | undefined {
  const family = familyOf(finish.material);
  if (!family) return undefined;
  const now = normalFinish(finish);
  const plain = chosen(family, now).marks.length === 0;
  return plain && Object.hasOwn(MATERIALS, family.id) ? MATERIALS[family.id] : build(family, now);
}

// ---------------------------------------------------------------------------------------------
// Names

const comma = (n: number): string => String(Math.round(n * 100) / 100).replace(".", ",");

/** "Cerámica blanca", but "cerámica verde oliva": only a colour of one word follows the noun. */
const agree = (colour: string, feminine: boolean): string =>
  feminine && /^(?:blanco|negro|rojo|amarillo|morado|rosado|dorado)$/.test(colour)
    ? colour.replace(/o$/, "a")
    : colour;

function nameOf(family: Family, finish: Finish): string {
  const { hex, tile, laying } = chosen(family, finish);
  const feminine = family.feminine === true;
  const own = hex === family.hex;
  let name = family.noun;
  if (admitted(family).color && !(own && family.quiet)) {
    name += ` ${agree(colourName(hex), feminine)}`;
  }
  if (!tile) return name;
  // Without the size, boards and ceilings are still clear; a tile is not.
  name += finish.tile || !family.quiet ? ` ${comma(tile.w / 10)} × ${comma(tile.h / 10)}` : "";
  if (laying !== (family.laying ?? "grid")) {
    if (laying === "herringbone") name += " en espiga";
    else if (laying === "grid") name += " en cuadrícula";
    else name += feminine ? " trabada" : " trabado";
  }
  if (Math.abs((finish.rotation ?? 0) % 90) === 45) name += " en diagonal";
  const joint = admitted(family).joint ? finish.joint : undefined;
  const parts = [
    ...(joint?.mm === undefined ? [] : [`${comma(joint.mm)} mm`]),
    ...(joint?.color === undefined ? [] : [colourName(joint.color)]),
  ];
  return parts.length > 0 ? `${name}, junta ${parts.join(" ")}` : name;
}

/** "Porcelanato gris claro 20 × 20, junta 2 mm". It does not say up to what height it goes. */
export function finishName(finish: Finish): string {
  const family = familyOf(finish.material);
  return family ? nameOf(family, normalFinish(finish)) : finish.material;
}

/** Every material as it comes, by its id. */
export const MATERIALS: Readonly<Record<string, Material>> = Object.fromEntries(
  LIST.map((family) => [family.id, build(family, { material: family.id })]),
);

/** By an id of today or of before. Ids come from people and from a model: `constructor` is not one. */
export const materialOf = (id: string): Material | undefined => finishMaterial({ material: id });

/** The material of a look of `DEFAULT_LOOKS`, or of the material that has that id. */
export const lookMaterial = (look: string): Material => {
  const id = Object.hasOwn(DEFAULT_LOOKS, look) ? DEFAULT_LOOKS[look] : look;
  const material = MARKS.get(id ?? "") ?? materialOf(id ?? "") ?? MATERIALS["sin-definir"];
  if (!material) throw new Error("the catalogue has lost its undefined material");
  return material;
};

export interface CatalogueEntry {
  readonly id: string;
  readonly name: string;
  /** Other names people use for it in Chile. */
  readonly words: string;
  readonly use: readonly Use[];
  readonly admits: Admits;
}

/** What there is to choose from, for the menus and for the AI. */
export const catalogue = (): readonly CatalogueEntry[] => ENTRIES;

const ENTRIES: readonly CatalogueEntry[] = LIST.filter((f) => f.id !== "sin-definir").map((f) => ({
  id: f.id,
  name: nameOf(f, { material: f.id }),
  words: f.words,
  use: f.use,
  admits: admitted(f),
}));

// ---------------------------------------------------------------------------------------------
// Finding one by its name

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

const STOP_WORDS = new Set(
  "de del la el los las un una con en para y a al por que tipo estilo quiero ponga ponle poner pon cambie mm cm metros".split(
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
  if (/\d/.test(query)) return 0;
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

/** Never the name of a material by themselves: they say where it goes. */
const PLACES = new Set(
  tokens(
    Object.values(GROUP_WORDS)
      .join(" ")
      .replace(/madera|vidrio/g, ""),
  ),
);

const INDEX = LIST.filter((f) => f.id !== "sin-definir").map((f) => {
  const name = tokens(f.noun);
  return {
    key: f.id,
    name: name.filter((word) => !PLACES.has(word)),
    other: [...name, ...tokens(`${GROUP_WORDS[f.group]} ${f.words}`)],
    special: tokens(f.special ?? ""),
    tones: tokens(f.tones ?? ""),
  };
});

/** Ids that fit what the person said or typed, best first. Empty when nothing fits. */
export const findMaterials = (text: string): string[] => rankMaterials(text).map((m) => m.key);

/**
 * The same with how well each one fits: two with the same score are a question for the person. A
 * score of 3 or more means that a word of its name was said.
 *
 * The size and the colour do not choose: every tile comes in any of them. They only count for what
 * is called by its colour, like black granite, and only once something else of it was said.
 */
export function rankMaterials(text: string): { key: string; score: number }[] {
  const colour = findColour(text.replace(/\bhasta\b.*$/i, ""));
  const query = tokens(colour ? colour.rest : text);
  const tint = tokens(colour?.words.join(" ") ?? "");
  const said = [...query, ...tint];
  const best = (words: readonly string[], q: string): number =>
    words.reduce((top, word) => Math.max(top, matches(q, word)), 0);
  const scored = INDEX.map(({ key, name, other, special, tones }) => {
    const score = query.reduce(
      (sum, q) => sum + Math.max(3 * best(name, q), 2 * best(other, q)),
      0,
    );
    if (score === 0) return { key, score };
    const toned = said.some((q) => best(tones, q) > 0) ? 0.5 : 0;
    const sister = special.length > 0 && !said.some((q) => best(special, q) > 0) ? 0.5 : 0;
    return { key, score: score + toned - sister };
  });
  const top = Math.max(0, ...scored.map((s) => s.score));
  return scored.filter((s) => s.score > 0 && s.score > top / 2).sort((a, b) => b.score - a.score);
}
