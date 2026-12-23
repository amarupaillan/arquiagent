import { readDims } from "./dims.ts";
import { plain } from "./kinds.ts";
import { readPrice } from "./price.ts";
import { publicUrl, siteOf } from "./sites.ts";
import type { Candidate, FoundFile } from "./types.ts";

/** Una página tal como la entrega el buscador. */
export interface Page {
  markdown: string;
  title: string | null;
  /** La imagen que el sitio declara como la del producto (`og:image`). */
  image: string | null;
  /** Dónde terminó, si el sitio redirige. */
  url: string | null;
}

/** Más texto que esto no es la ficha de un producto. */
const MAX_TEXT = 200_000;
const MAX_TITLE = 400;

/** Del mejor al peor. Los cuatro primeros se ven en la maqueta; los demás se guardan como vienen. */
export const FORMATS = ["glb", "step", "fbx", "obj", "dwg", "rfa", "skp", "zip"] as const;
export type Format3d = (typeof FORMATS)[number];

const GENERIC_HEAD =
  /^(?:dimensions?|dimensiones|medidas|specifications?|especificaciones|values?|valor|imperial|metric|m[eé]tric[ao]|models?|modelo)\b/i;

/** El texto de un enlace puede traer un ícono adentro: `[Revit ![Revit](…)](…)`. */
const LINK =
  /\[((?:[^[\]\n]|!\[[^\]\n]{0,200}\]\([^)\n]{0,600}\)){0,200})\]\(\s*<?(https?:\/\/[^\s)>]{1,2000})/g;

export type Read = Pick<
  Candidate,
  | "title"
  | "brand"
  | "model"
  | "dims"
  | "dimsSource"
  | "dimsUnclear"
  | "price"
  | "photo"
  | "file"
  | "ready"
  | "licenseUrl"
>;

/** Lo que una página dice de su producto. Lo que no dice queda en blanco. */
export function readPage(url: URL, page: Page, fallbackTitle: string): Read {
  const text = page.markdown
    .slice(0, MAX_TEXT)
    .replace(/\s+/g, (space) => (space.includes("\n") ? "\n" : " "));
  const fullTitle = (page.title ?? fallbackTitle).slice(0, MAX_TITLE);
  const title = columnTitle(text, fullTitle) ?? titleOf(fullTitle);
  const { dims, source, unclear } = readDims(text);
  const file = fileIn(url, text);
  return {
    title,
    brand: brandOf(url, fullTitle, text),
    model: modelOf(title),
    dims,
    dimsSource: source,
    dimsUnclear: unclear,
    price: readPrice(text, siteOf(url), title),
    photo: page.image === null ? null : (publicUrl(page.image, url.href)?.href ?? null),
    file,
    ready: file?.format === "glb",
    licenseUrl: termsIn(url, text),
  };
}

/**
 * Página con todos los modelos de una línea que muestra las medidas de uno solo (Rational): el nombre
 * es el de esa columna, no el de la línea. Si no, las medidas de uno pasarían por las de todos.
 */
function columnTitle(text: string, page: string): string | null {
  const names = new Set<string>();
  const table = /^\| *\|([^|\n]{2,80})\|(?: *\|)*\n\|[ :|-]+\n((?:\|[^\n]*\n?){1,40})/gm;
  for (const [, name = "", rows = ""] of text.matchAll(table)) {
    if (/^\| *(?:width|ancho|anchura|frente) *\|/im.test(rows)) names.add(tidy(name));
  }
  const [only = ""] = names;
  // "Dimensions" o "Value" también encabezan columnas: un modelo parte como la línea de la página.
  const line = plain(only).split(" ")[0] ?? "";
  const known = line.length > 2 && plain(page).split(" ").includes(line);
  return names.size === 1 && known && !GENERIC_HEAD.test(only) ? only : null;
}

const tidy = (raw: string): string => raw.slice(0, MAX_TITLE).replace(/\s+/g, " ").trim();

/** Sin el nombre del sitio, que casi siempre va al final: "TS-49-HC | True". */
export const titleOf = (raw: string): string =>
  (tidy(raw).split(/ (?:[|–—·»]|-) /)[0] ?? "").trim().slice(0, 120) || "Producto";

/**
 * Marca: la que la página dice que es, o el nombre del sitio si aparece en el título. El nombre de
 * una tienda no es la marca de lo que vende, así que ante la duda queda en blanco.
 */
function brandOf(url: URL, title: string, text: string): string | null {
  const said =
    /(?:^|[\n|*])\s*(?:brand|marca|manufacturer|fabricante)[\s*]*[:|]\s*\**([\p{L}\d][\p{L}\d &.'-]{1,39})/iu.exec(
      text,
    );
  if (said?.[1]) return said[1].trim();
  const domain = siteOf(url).split(".")[0] ?? "";
  const store = /shop|store|tienda|market|outlet|supply|depot|parts/.test(domain);
  const word = title
    .split(/[^\p{L}\d]+/u)
    .find((item) => item.length > 2 && plain(item) === domain);
  return store ? null : (word ?? null);
}

/** Código de modelo: letras mayúsculas y números juntos, como "XEVC-0711-GPLM" o "TS-49-HC". */
export function modelOf(title: string): string | null {
  const codes = title.match(/(?<![\p{L}\d])[A-Z\d]+(?:[-./][A-Z\d]+)*(?![\p{L}\d])/gu) ?? [];
  const real = codes.filter((code) => /[A-Z]/.test(code) && /\d/.test(code) && code.length > 2);
  return real.sort((a, b) => b.length - a.length)[0]?.slice(0, 60) ?? null;
}

/** El mejor archivo 3D que la página ofrece para bajar, si está en el mismo sitio. */
function fileIn(url: URL, text: string): FoundFile | null {
  const found: FoundFile[] = [];
  for (const match of text.matchAll(LINK)) {
    const [, label = "", href = ""] = match;
    const link = publicUrl(href);
    if (!link || siteOf(link) !== siteOf(url)) continue;
    // El botón suele decir solo "Download": qué baja se lee justo antes.
    const before =
      text
        .slice(Math.max(0, match.index - 60), match.index)
        .split("\n")
        .at(-1) ?? "";
    const format = format3d(link, `${before} ${label}`);
    if (format) found.push({ url: link.href, format });
  }
  const rank = (file: FoundFile): number => FORMATS.indexOf(file.format as Format3d);
  return found.sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

export function format3d(link: URL, words: string): Format3d | null {
  const path = link.pathname.toLowerCase();
  const extension = /\.([a-z]{3,4})$/.exec(path)?.[1];
  if (extension === "glb") return "glb";
  if (extension === "stp" || extension === "step") return "step";
  if (extension === "fbx" || extension === "obj") return extension;
  if (extension === "rfa" || extension === "skp") return extension;
  const about = `${path} ${words}`.toLowerCase();
  // Un DWG o un ZIP puede traer el plano en 2D, un manual o cualquier otra cosa.
  const solid = /(?:^|[^a-z\d])i?3-?d(?![a-z])|revit|\bbim\b/.test(about);
  const flat = /(?:^|[^a-z\d])i?2-?d(?![a-z])/.test(about);
  if (!solid || flat) return null;
  return extension === "dwg" || extension === "zip" ? extension : null;
}

/** Página del sitio con las condiciones de uso, para que se pueda revisar. */
function termsIn(url: URL, text: string): string | null {
  for (const [, label = "", href = ""] of text.matchAll(LINK)) {
    if (!/terms|legal|condiciones|términos|copyright|note legali|aviso/i.test(label)) continue;
    const link = publicUrl(href);
    if (link && siteOf(link) === siteOf(url)) return link.href;
  }
  return null;
}
