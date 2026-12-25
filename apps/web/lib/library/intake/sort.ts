import { plain } from "../kinds.ts";
import { codesOf, modelOf } from "../model-code.ts";
import { shelfOf } from "./folders.ts";

/** Marca que distingue a uno de la lista, que todavía no está en la librería. */
export const SHEET = "sheet:";
/** Y a uno nuevo, reconocido en esta misma tanda. */
export const FRESH = "new:";

/** Un equipo al que se le pueden sumar archivos: ya está en la librería, o su ficha está lista. */
export interface Known {
  /** El id del producto, o `SHEET` y su ficha si es de la lista y todavía no está guardado. */
  key: string;
  brand: string | null;
  model: string | null;
  name: string;
}

export type Kind = "model" | "photo" | "sheet";
export interface Loose {
  id: string;
  /** Con las carpetas en que venía: suelen decir la marca y el modelo. */
  path: string;
  /** Lo que se leyó de un PDF. */
  text?: string | undefined;
}

export interface Fresh {
  brand: string;
  model: string;
  name: string;
}
export type Target = { known: string } | { fresh: Fresh };

export interface Group {
  id: string;
  files: string[];
  /** null: hay que preguntar. */
  target: Target | null;
  /** Por qué se pregunta. null: está claro. */
  doubt: "which" | "sure" | "new" | "brochure" | null;
  /** Entre cuáles elegir, del más probable al menos. */
  options: string[];
  /** Lo que se alcanzó a entender, para no partir de cero. */
  guess: Fresh;
}

const KINDS: Readonly<Record<string, Kind>> = {
  ...Object.fromEntries(
    ["glb", "step", "stp", "fbx", "obj", "dwg", "rfa", "skp"].map((ext) => [ext, "model"]),
  ),
  ...Object.fromEntries(["jpg", "jpeg", "png", "webp"].map((ext) => [ext, "photo"])),
  pdf: "sheet",
};
const extensionOf = (path: string): string =>
  /\.([a-z\d]{1,5})$/i.exec(path)?.[1]?.toLowerCase() ?? "";

const FLAT = /(?:^|[^a-z\d])2-?d(?![a-z])/i;
/** Qué es un archivo por su nombre, o por qué no sirve. El servidor mira después lo que trae adentro. */
export function kindOfFile(path: string): Kind | { why: string } {
  const ext = extensionOf(path);
  const name = path.split("/").at(-1) ?? path;
  if (ext === "dwg" && FLAT.test(name)) return { why: "Es un dibujo en 2D: la maqueta no lo usa." };
  const kind = KINDS[ext];
  if (kind) return kind;
  switch (ext) {
    case "dxf":
      return { why: "Es un dibujo en 2D: la maqueta no lo usa." };
    case "mtl":
      return { why: "Acompaña a un OBJ y no hace falta." };
    case "heic":
      return { why: "Es una foto HEIC. Guárdela como JPG y tráigala de nuevo." };
    case "rvt":
      return {
        why: "Es un proyecto de Revit completo. Pida la familia (RFA) o, mejor, STEP o FBX.",
      };
    case "rar":
    case "7z":
      return { why: "Ese paquete no lo abro. Guárdelo como ZIP." };
    default:
      return { why: "No es una foto, una ficha en PDF ni un 3D que conozca." };
  }
}

const MAX_CODE = 40;
const MIN_CODE = 2;
/** En un texto largo, dos letras juntas aparecen por casualidad. */
const MIN_IN_TEXT = 3;
const MAX_WORDS = 20_000;
const TITLE_WORDS = 120;
const MAX_OPTIONS = 6;

/**
 * Reparte los archivos por equipo. Lo que no está claro queda como pregunta, nunca adivinado. Se pasa
 * dos veces: un equipo nuevo que se reconoció por su 3D sirve para entender la ficha que venía al lado.
 */
export function sortFiles(
  files: readonly Loose[],
  known: readonly Known[],
  /** De qué marca es cada carpeta, según la persona. */
  told: Readonly<Record<string, string>> = {},
): Group[] {
  const first = sortOnce(files, known, new Map(), told);
  const paths = new Map(files.map(({ id, path }) => [id, folderOf(path)]));
  const fresh = first.flatMap(({ id, target }): Known[] =>
    target && "fresh" in target ? [{ key: id, ...target.fresh }] : [],
  );
  const inFolder = new Map<string, Set<string>>();
  for (const { id, target, files: ids } of first) {
    if (!target) continue;
    for (const folder of ids.map((file) => paths.get(file) ?? "")) {
      inFolder.set(folder, (inFolder.get(folder) ?? new Set()).add(id));
    }
  }
  return sortOnce(files, [...known, ...fresh], inFolder, told);
}
/** Las marcas que ya se conocen, para reconocerlas en una carpeta. */
export const brandsOf = (known: readonly Known[]): string[] => [
  ...new Set(known.flatMap(({ brand }) => (brand ? [brand] : []))),
];
const folderOf = (path: string): string => path.split("/").slice(0, -1).join("/");

function sortOnce(
  files: readonly Loose[],
  known: readonly Known[],
  /** Los equipos ya reconocidos en cada carpeta. */
  inFolder: ReadonlyMap<string, ReadonlySet<string>>,
  told: Readonly<Record<string, string>>,
): Group[] {
  const byCode = new Map<string, Known[]>();
  for (const item of known) {
    for (const code of codesOf(item.model ?? item.name)) {
      if (code.length < MIN_CODE || code.length > MAX_CODE) continue;
      byCode.set(code, [...(byCode.get(code) ?? []), item]);
    }
  }
  const brands = brandsOf(known);
  const groups = new Map<string, Group>();

  for (const file of files) {
    const { target, doubt, options, guess, same } = place(file);
    const id = target
      ? "known" in target
        ? target.known
        : `${FRESH}${plain(`${target.fresh.brand} ${target.fresh.model}`)}`
      : `ask:${options.join("|")}:${same}`;
    const group = groups.get(id);
    if (group) group.files.push(file.id);
    else groups.set(id, { id, files: [file.id], target, doubt, options, guess });
  }
  // Primero lo que hay que contestar.
  return [...groups.values()].sort((a, b) => Number(b.doubt !== null) - Number(a.doubt !== null));

  function place(file: Loose): Omit<Group, "id" | "files"> & { same: string } {
    const parts = file.path.split("/").filter(Boolean);
    const stem = (parts.pop() ?? "").replace(/\.[a-z\d]{1,5}$/i, "");
    // La carpeta más cercana manda sobre las de afuera.
    const places = [stem, ...parts.reverse()];
    const said = ` ${plain(places.join(" "))} `;
    const shelf = shelfOf(file.path, brands, told);
    const named = shelf?.brand
      ? [shelf.brand]
      : brands.filter((brand) => said.includes(` ${plain(brand)} `));
    const read = guessOf(places, named, file.text);
    // El PDF y la foto dicen más que el modelo en su nombre: "XM-33 manual de uso".
    const isModel = kindOfFile(file.path) === "model";
    const guess: Fresh = shelf
      ? {
          brand: shelf.brand,
          model: isModel ? shelf.model : read.model || shelf.model,
          name: shelf.name,
        }
      : read;
    // Los archivos de un mismo equipo sin reconocer se preguntan una sola vez.
    const same = plain(`${guess.brand} ${guess.model || guess.name}`) || file.id;

    for (const text of places) {
      const hits = hitsIn(plain(text).split(" "), byCode);
      if (hits.length === 0) continue;
      const items = unique(hits.flatMap((hit) => hit.items));
      const ofBrand = items.filter(
        ({ brand }) => named.length === 0 || named.includes(brand ?? ""),
      );
      const [only, ...others] = ofBrand;
      if (!only) return { target: null, doubt: "which", options: keysOf(items), guess, same };
      if (others.length > 0) {
        return { target: null, doubt: "which", options: keysOf(ofBrand), guess, same };
      }
      // "CUBE" o "R-102" también son palabras y números sueltos: solo valen junto a su marca.
      const code = Math.max(...hits.map((hit) => hit.code.length));
      const long = code >= 5 && hits.some((hit) => /\d/.test(hit.code) && /[a-z]/.test(hit.code));
      if (named.length > 0 || long) {
        return { target: targetOf(only), doubt: null, options: [], guess, same };
      }
      return { target: null, doubt: "sure", options: [only.key], guess, same };
    }

    if (file.text) {
      const words = plain(file.text).split(" ").slice(0, MAX_WORDS);
      const spoken = ` ${words.join(" ")} `;
      const items = unique(
        hitsIn(words, byCode).flatMap((hit) => (hit.code.length < MIN_IN_TEXT ? [] : hit.items)),
      ).filter(({ brand }) => brand !== null && spoken.includes(` ${plain(brand)} `));
      const [only, ...others] = items;
      if (only && others.length === 0) {
        // Al comienzo es el título. Más abajo puede ser un repuesto o un accesorio de otro equipo.
        const first = hitsIn(words.slice(0, TITLE_WORDS), byCode).some((hit) =>
          hit.items.includes(only),
        );
        return first
          ? { target: targetOf(only), doubt: null, options: [], guess, same }
          : { target: null, doubt: "sure", options: [only.key], guess, same };
      }
      if (only) return { target: null, doubt: "brochure", options: keysOf(items), guess, same };
    }

    const { brand, model } = guess;
    if (brand && model) return { target: { fresh: guess }, doubt: null, options: [], guess, same };
    // "IMG_2041.jpg" en la carpeta de un solo equipo: lo más probable es que sea suyo.
    const [near, ...more] = file.path.includes("/")
      ? (inFolder.get(folderOf(file.path)) ?? [])
      : [];
    if (near && more.length === 0) {
      return { target: null, doubt: "sure", options: [near], guess, same: "" };
    }
    return { target: null, doubt: "new", options: [], guess, same };
  }
}

const targetOf = ({ key, brand, model, name }: Known): Target =>
  key.startsWith(FRESH)
    ? { fresh: { brand: brand ?? "", model: model ?? "", name } }
    : { known: key };
const unique = (items: readonly Known[]): Known[] => [...new Set(items)];
const keysOf = (items: readonly Known[]): string[] =>
  items.slice(0, MAX_OPTIONS).map(({ key }) => key);

interface Hit {
  code: string;
  from: number;
  to: number;
  items: readonly Known[];
}
/** Modelos nombrados con palabras completas. Si uno está dentro de otro, vale el más largo. */
function hitsIn(words: readonly string[], byCode: ReadonlyMap<string, Known[]>): Hit[] {
  const hits: Hit[] = [];
  for (let from = 0; from < words.length; from += 1) {
    let code = "";
    for (let to = from; to < words.length; to += 1) {
      code += words[to] ?? "";
      if (code.length > MAX_CODE) break;
      const items = byCode.get(code);
      if (items) hits.push({ code, from, to, items });
    }
  }
  return hits.filter(
    (hit) =>
      !hits.some(
        (other) =>
          other.code.length > hit.code.length && other.from <= hit.from && other.to >= hit.to,
      ),
  );
}

/** Nombres que pone la cámara o el teléfono, y no dicen nada del equipo. */
const CAMERA =
  /^(?:img|dscn?|pxl|foto|fotos|photo|photos|image|images|imagen|imagenes|scan|whatsapp|screenshot|captura|front|frente|side|lado|back|placa)?[\s\d]*(?:de|at|pm|am|\s|\d)*$/;
/** Lo que dice de qué es el archivo, y no de qué equipo. */
const ABOUT =
  /\b(?:3 ?d|2 ?d|step|stp|fbx|obj|dwg|rfa|revit|bim|cad|glb|skp|fotos?|photos?|imagen(?:es)?|images?|ficha(?: tecnica)?|spec ?sheet|spec|datasheet|manual|brochure|catalogo|front|frente|side|lado|back|atras|placa|rev ?\w|v\d+|copia|copy|final|planos?|drawings?)\b/g;

function guessOf(places: readonly string[], named: readonly string[], text = ""): Fresh {
  const useful = places.filter((place) => !CAMERA.test(plain(place)) && cleaned(place) !== "");
  const first = useful[0] ?? "";
  const brand =
    (named.length === 1 ? named[0] : undefined) ??
    /(?:^|\n)\s*(?:brand|marca|manufacturer|fabricante)\s*:\s*([\p{L}\d][\p{L}\d &.'-]{1,39})/iu
      .exec(text)?.[1]
      ?.trim() ??
    "";
  const model = modelOf(first.replaceAll("_", " ")) ?? "";
  const name = cleaned(first).slice(0, 120);
  // El modelo solo no dice qué es: la casilla queda vacía para que se note.
  return { brand, model, name: plain(name) === plain(model) ? "" : name };
}

/** "ficha_tecnica-CO-500 (1)" → "CO-500". */
function cleaned(place: string): string {
  const about = new RegExp(ABOUT, "gi");
  return place
    .replaceAll("_", " ")
    .replace(/\(\d+\)/g, " ")
    .replace(about, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–—.,]+|[\s\-–—.,]+$/g, "");
}
