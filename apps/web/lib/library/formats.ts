/**
 * Los archivos que recibe la librería, y qué pasa con cada uno. De aquí salen lo que acepta el botón, lo
 * que se rechaza con su motivo y lo que se explica en pantalla: así no se contradicen.
 */
export type FormatUse = "model" | "drawing" | "sheet" | "photo" | "package";
/** `partial`: se abre con un límite. `kept`: se guarda sin abrirlo. `no`: no se recibe. */
export type FormatState = "opens" | "partial" | "kept" | "no";

export interface FormatInfo {
  /** Sin punto y en minúsculas. La primera es la que se nombra. */
  extensions: readonly [string, ...string[]];
  name: string;
  use: FormatUse;
  state: FormatState;
  /** Qué pasa con él. */
  what: string;
  /** Qué traer en su lugar, o además. null: nada. */
  instead: string | null;
}

const UNITS = "Se ve en la maqueta, pero no dice en qué unidad está: no se toman sus medidas.";
const SHEET = "Tráigalo con su ficha, que dice las medidas.";
const SOLID = "Si el fabricante lo tiene en STEP o en DWG 3D, tráigalo también.";

/** Del que más conviene al que menos, en cada uso. */
export const LIBRARY_FORMATS: readonly FormatInfo[] = [
  {
    extensions: ["step", "stp"],
    name: "STEP",
    use: "model",
    state: "opens",
    what: "Se ve en la maqueta, con sus medidas y colores.",
    instead: null,
  },
  {
    extensions: ["glb"],
    name: "GLB",
    use: "model",
    state: "opens",
    what: "Se ve en la maqueta tal como viene.",
    instead: null,
  },
  {
    extensions: ["dwg"],
    name: "DWG",
    use: "model",
    state: "partial",
    what: "Si tiene volumen, se ve en la maqueta. Si es un dibujo plano, se guarda en la ficha.",
    instead: null,
  },
  {
    extensions: ["dxf"],
    name: "DXF",
    use: "model",
    state: "partial",
    what: "Si tiene volumen, se ve en la maqueta. Si es un dibujo plano, se guarda en la ficha.",
    instead: null,
  },
  {
    extensions: ["fbx"],
    name: "FBX",
    use: "model",
    state: "opens",
    what: "Se ve en la maqueta, con sus medidas y colores, sin texturas.",
    instead: null,
  },
  {
    extensions: ["iges", "igs"],
    name: "IGES",
    use: "model",
    state: "opens",
    what: "Se ve en la maqueta, con sus medidas.",
    instead: null,
  },
  {
    extensions: ["dae"],
    name: "Collada",
    use: "model",
    state: "opens",
    what: "Se ve en la maqueta, con sus medidas y colores, sin texturas.",
    instead: null,
  },
  {
    extensions: ["gltf"],
    name: "GLTF",
    use: "model",
    state: "partial",
    what: "Se ve en la maqueta si trae todo adentro. Si depende de otros archivos, solo se guarda.",
    instead: "Sirve el GLB, que trae todo junto.",
  },
  {
    extensions: ["obj"],
    name: "OBJ",
    use: "model",
    state: "partial",
    what: UNITS,
    instead: SHEET,
  },
  {
    extensions: ["stl"],
    name: "STL",
    use: "model",
    state: "partial",
    what: UNITS,
    instead: SHEET,
  },
  {
    extensions: ["3ds"],
    name: "3DS",
    use: "model",
    state: "partial",
    what: UNITS,
    instead: SHEET,
  },
  {
    extensions: ["rfa"],
    name: "Familia de Revit",
    use: "model",
    state: "kept",
    what: "Se guarda, pero la maqueta no lo abre: su forma solo la lee Revit.",
    instead: SOLID,
  },
  {
    extensions: ["skp"],
    name: "SketchUp",
    use: "model",
    state: "kept",
    what: "Se guarda, pero la maqueta no lo abre: su forma solo la lee SketchUp.",
    instead: SOLID,
  },
  {
    extensions: ["ifc"],
    name: "IFC",
    use: "model",
    state: "no",
    what: "Todavía no lo abro.",
    instead: SOLID,
  },
  {
    extensions: ["rvt"],
    name: "Proyecto de Revit",
    use: "model",
    state: "no",
    what: "Es un proyecto completo de Revit, y solo lo abre Revit.",
    instead: "Pida al fabricante el equipo en STEP o en DWG 3D.",
  },
  {
    extensions: ["svg"],
    name: "SVG",
    use: "drawing",
    state: "no",
    what: "Todavía no lo abro aquí.",
    instead: "Si es la foto del equipo, tráigala en JPG o PNG.",
  },
  {
    extensions: ["pdf"],
    name: "PDF",
    use: "sheet",
    state: "opens",
    what: "Es la ficha. Si nombra el modelo, llena las medidas y conexiones que falten, por confirmar.",
    instead: null,
  },
  {
    extensions: ["jpg", "jpeg"],
    name: "JPG",
    use: "photo",
    state: "opens",
    what: "Es una foto del equipo.",
    instead: null,
  },
  {
    extensions: ["png"],
    name: "PNG",
    use: "photo",
    state: "opens",
    what: "Es una foto del equipo.",
    instead: null,
  },
  {
    extensions: ["webp"],
    name: "WEBP",
    use: "photo",
    state: "opens",
    what: "Es una foto del equipo.",
    instead: null,
  },
  {
    extensions: ["heic", "heif"],
    name: "HEIC",
    use: "photo",
    state: "no",
    what: "Es una foto de iPhone que no abro.",
    instead: "Guárdela como JPG y tráigala de nuevo.",
  },
  {
    extensions: ["zip"],
    name: "ZIP",
    use: "package",
    state: "opens",
    what: "Se abre y se reparte lo que trae.",
    instead: null,
  },
  {
    extensions: ["rar", "7z"],
    name: "RAR y 7Z",
    use: "package",
    state: "no",
    what: "Ese paquete no lo abro.",
    instead: "Guárdelo como ZIP, o arrastre la carpeta.",
  },
];

const BY_EXTENSION: ReadonlyMap<string, FormatInfo> = new Map(
  LIBRARY_FORMATS.flatMap((format) =>
    format.extensions.map((extension) => [extension, format] as const),
  ),
);
/** Lo que se sabe de un archivo por su extensión. null: no se conoce. */
export const formatByExtension = (extension: string): FormatInfo | null =>
  BY_EXTENSION.get(extension.toLowerCase()) ?? null;

/** Para el `accept` de un botón que elige archivos. */
export const ACCEPTED: string = LIBRARY_FORMATS.filter(({ state }) => state !== "no")
  .flatMap(({ extensions }) => extensions.map((extension) => `.${extension}`))
  .join(",");
