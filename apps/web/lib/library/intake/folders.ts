import { BRANDS } from "../brands.ts";
import { kindOf, plain } from "../kinds.ts";
import { modelOf } from "../model-code.ts";

/** Lo que dicen las carpetas de un archivo ordenado como "Marca / Tipo / código". */
export interface Shelf {
  /** Vacía: hay que preguntarla. */
  brand: string;
  /** Qué es, en singular: "Horno regenerador". */
  name: string;
  model: string;
  /** La carpeta que lleva la marca, o que debería. */
  folder: string;
}

const MIN_TYPE = 4;
const MAX_MODEL = 80;
/** Carpetas que ordenan y no dicen qué equipo es. */
const LOOSE =
  /^(?:3 ?d|2 ?d|cad|dwg|dxf|autocad|bim|revit|rfa|step|stp|fbx|obj|glb|modelos?|archivos?|bloques?|fotos?|imagen(?:es)?|images?|pdf|fichas?(?: tecnicas?)?|manuales|varios|otros|nuev[ao]s?|descargas|downloads|files|equipos?|marcas?|proyectos?|catalogos?|biblioteca|libreria)$/;

/** Una marca conocida que es el nombre entero de la carpeta. "Electrolux" también es "Electrolux Professional". */
function brandNamed(folder: string, known: readonly string[]): string | null {
  const said = plain(folder);
  return (
    known.find((brand) => plain(brand) === said) ??
    known.find((brand) => plain(brand).startsWith(`${said} `)) ??
    BRANDS.find((brand) => plain(brand) === said) ??
    null
  );
}

/** "Equipos Rational": la marca conocida que va con otras palabras. Con dos, no se sabe cuál. */
function brandInside(folder: string, known: readonly string[]): string | null {
  const said = ` ${plain(folder)} `;
  const inside = known.filter((brand) => said.includes(` ${plain(brand)} `));
  return inside.length === 1 ? (inside[0] ?? null) : null;
}

/**
 * Lee "Marca / Tipo / código.dwg", que es como se ordena una carpeta de equipos. null: no está ordenado
 * así. La marca se da por sabida solo si es conocida, o si la persona ya dijo de quién es esa carpeta.
 */
export function shelfOf(
  path: string,
  known: readonly string[],
  told: Readonly<Record<string, string>>,
): Shelf | null {
  const parts = path.split("/").filter(Boolean);
  const stem = (parts.pop() ?? "").replace(/\.[a-z\d]{1,5}$/i, "");
  while (parts.length > 0 && LOOSE.test(plain(parts.at(-1) ?? ""))) parts.pop();
  const [type, above] = [parts.at(-1) ?? "", parts.at(-2) ?? ""];
  if (above === "" || /\d/.test(type) || plain(type).length < MIN_TYPE) return null;
  if (LOOSE.test(plain(above)) || brandNamed(type, known) !== null) return null;
  const model = codeOf(stem);
  if (model === null) return null;
  const folder = parts.slice(0, -1).join("/");
  // "Electrolux / Lavavajillas / Capota": la marca puede estar más arriba, y la sección dice qué es.
  const brands = parts
    .slice(0, -1)
    .map((name) => brandNamed(name, known) ?? brandInside(name, known));
  const brand = told[folder]?.trim() || brands.findLast((name) => name !== null) || "";
  const isSection = brands.at(-1) === null && kindOf(above) !== null;
  const name = isSection ? `${above} ${singular(type).toLowerCase()}` : singular(type);
  return { brand, name: name.charAt(0).toUpperCase() + name.slice(1), model, folder };
}

/**
 * El modelo que dice el nombre del archivo, entero: "HHT282E CHT282E" es un 3D que sirve para los dos, y
 * "RRO 082-102 C-D-E" no es lo mismo que "RRO 112-142 C-D-E".
 */
function codeOf(stem: string): string | null {
  const text = stem
    .replaceAll("_", " ")
    .replace(/\(\d+\)|\b[23]-?d\b/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–—.,]+|[\s\-–—.,]+$/g, "");
  // "autocad-3d-dwg-triturador-xm-33-230": lo escribió un sitio web, y el modelo está perdido adentro.
  if (text.length > MAX_MODEL || !/\d/.test(text) || !/^[A-Z\d]/.test(text)) return null;
  // "371021 E7INEH4000": el número del catálogo y el código. Sirve buscarlo por cualquiera de los dos.
  const both = /^(\d{5,8}) ([A-Z\d-]+)$/.exec(text);
  if (both) return `${both[2]} (${both[1]})`;
  if (/^\d{5,8}$/.test(text)) return text;
  return modelOf(text) === null && !/^[A-Z]+ \d/.test(text) ? null : text;
}

/** "Carros mantenedores" → "Carro mantenedor". Se detiene en el "de": "Procesador de vegetales". */
function singular(name: string): string {
  const words = name.trim().split(/\s+/);
  const stop = words.findIndex((word) => /^(?:de|para|con|a|al)$/i.test(word));
  if (!/[aeo]s$/i.test(words[0] ?? "")) return name.trim();
  return words
    .map((word, i) =>
      stop >= 0 && i > stop ? word : word.replace(/([rnld])es$/i, "$1").replace(/([aeo])s$/i, "$1"),
    )
    .join(" ");
}

export interface FolderAsked {
  folder: string;
  /** Cuántos archivos esperan esa respuesta. */
  files: number;
  /** Lo que parece ser la marca. Vacío: el nombre de la carpeta no es una. */
  guess: string;
}

/** Secciones de una cocina o de un proyecto: no son una marca. */
const SECTION =
  /\b(?:lavander\w*|lava\w+|coccion|cocinas?|frio|refrigera\w*|preparacion|extraccion|campanas?|hornos?|bar|cafeteria|pasteleria|panaderia|autoservicio|bodega|muebles?|equip\w*|acero|zona|area|proyecto|cliente|linea)\b/;

/** Las carpetas de las que falta saber la marca: se pregunta una vez por carpeta y no por archivo. */
export function foldersToAsk(paths: readonly string[], known: readonly string[]): FolderAsked[] {
  const asked = new Map<string, number>();
  for (const path of paths) {
    const shelf = shelfOf(path, known, {});
    if (shelf && shelf.brand === "") asked.set(shelf.folder, (asked.get(shelf.folder) ?? 0) + 1);
  }
  return [...asked].map(([folder, files]) => {
    const name = folder.split("/").at(-1) ?? folder;
    return { folder, files, guess: SECTION.test(plain(name)) ? "" : name };
  });
}
