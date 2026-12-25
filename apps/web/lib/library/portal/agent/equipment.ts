import { kindOf, plain } from "../../kinds.ts";
import { modelOf } from "../../model-code.ts";
import { FORMATS, type Format3d, readPage, titleOf } from "../../page.ts";
import { readDims } from "../../dims.ts";
import { isProductPath } from "../../suppliers.ts";
import type { Dims, Family, Mount } from "../../types.ts";
import { type Need, readNeeds } from "../needs.ts";
import { asPage, fileOf, nameIn } from "./gather.ts";
import type { PageLink, Snapshot } from "./page-scripts.ts";
import type { Reach } from "./recipes.ts";

/** Un equipo como sale en una página del portal, con todo lo que ofrece bajar. */
export interface Equipment {
  page: string;
  /** Lo que lo distingue de los demás de esa página. null: la página es de este solo equipo. */
  part: string | null;
  title: string;
  model: string | null;
  category: string;
  family: Family;
  mount: Mount | null;
  dims: Dims | null;
  dimsSource: string | null;
  needs: Need[];
  /** Del formato que mejor se abre al que menos: STEP, FBX y OBJ antes que DWG y Revit. */
  models: Array<{ url: string; format: Format3d }>;
  sheets: string[];
  photos: string[];
}

const MAX_SHEETS = 2;
const MAX_PHOTOS = 6;
/** Lo que se llama ficha. Un manual o un folleto de toda la línea no es la ficha de un equipo. */
const SHEET =
  /\b(?:spec(?:s|ification)?s?(?: sheets?)?|ficha(?: tecnica)?|data ?sheets?|cut ?sheets?|hoja (?:de datos|tecnica)|technical data|datenblatt|submittal)\b/;
const NOT_SHEET =
  /\b(?:manual|warranty|garantia|parts|repuestos|brochure|folleto|catalog\w*|install\w*|instal\w*)\b/;
/** Una parte del dibujo o del archivo, no el nombre de un equipo. */
const VIEW =
  /\b(?:front|side|top|plan|rear|back|elevation|view|vista|frente|planta|lateral|family|familia|model|modelo|all|todos|spec(?:ification)?s?|sheets?|data|ficha|tecnica|technical)\b/gi;

const nameOf = (link: PageLink): string =>
  nameIn(link.near).replace(VIEW, " ").replace(/\s+/g, " ").trim();

function isSheet(link: PageLink, url: URL): boolean {
  const said = plain(`${link.text} ${url.pathname.split("/").at(-1) ?? ""}`);
  const pdf = /\.pdf$/i.test(url.pathname) || /\bpdf\b/.test(said);
  return pdf && SHEET.test(said) && !NOT_SHEET.test(said);
}

/** Los equipos de una página. Vacío: es una lista, una portada, o no dice de qué equipo es. */
export function equipmentOn(shot: Snapshot, reach: Reach): Equipment[] {
  const url = new URL(shot.href);
  url.hash = "";
  const models: Array<{ name: string; near: string; url: string; format: Format3d }> = [];
  const sheets: Array<{ name: string; near: string; url: string }> = [];
  for (const link of shot.links) {
    const file = reach.open(link.href, shot.href);
    if (!file) continue;
    const { near } = link;
    const format = fileOf(link, file);
    if (format) models.push({ name: nameOf(link), near, url: file.href, format });
    else if (isSheet(link, file)) sheets.push({ name: nameOf(link), near, url: file.href });
  }
  const read = readPage(url, asPage(shot), shot.title);
  const names = new Set([...models, ...sheets].flatMap(({ name }) => (name ? [plain(name)] : [])));
  // "Vista frontal" y "Revit 2021" no son equipos: con más de un nombre con número, o que dice qué es, es una lista.
  const rows = [...names].filter((name) => /\d/.test(name) || kindOf(name) !== null);

  if (rows.length > 1) {
    return rows.flatMap((row) => {
      const mine = [...models, ...sheets].filter(({ name }) => plain(name) === row);
      const [first] = mine;
      if (!first) return [];
      const title = titleOf(first.name);
      const { dims, source } = readDims(first.near);
      return [
        {
          ...about(title, `${title} ${shot.title}`),
          page: url.href,
          part: row.replaceAll(" ", "-"),
          dims,
          dimsSource: source,
          needs: [],
          models: sorted(models.filter(({ name }) => plain(name) === row)),
          sheets: urls(sheets.filter(({ name }) => plain(name) === row)).slice(0, MAX_SHEETS),
          photos: [],
        },
      ];
    });
  }

  const own = read.model !== null || kindOf(read.title) !== null;
  const [row] = rows;
  const named = [...models, ...sheets].find(({ name }) => row !== undefined && plain(name) === row);
  const title = own || !named ? read.title : titleOf(named.name);
  const product = isProductPath(url) === true;
  const known = own || named !== undefined || product;
  const enough =
    models.length > 0 ||
    (sheets.length > 0 && (read.model !== null || product)) ||
    (read.dims !== null && read.model !== null);
  if (!known || !enough) return [];
  const photos = [read.photo, ...(shot.images ?? [])].flatMap((src) => {
    const photo = src === null ? null : reach.open(src, shot.href);
    return photo ? [photo.href] : [];
  });
  return [
    {
      ...about(title, `${title} ${shot.title} ${url.pathname.replace(/[-_/]+/g, " ")}`),
      page: url.href,
      part: null,
      dims: read.dims,
      dimsSource: read.dimsSource,
      needs: readNeeds(shot.markdown),
      models: sorted(models),
      sheets: urls(sheets).slice(0, MAX_SHEETS),
      photos: [...new Set(photos)].slice(0, MAX_PHOTOS),
    },
  ];
}

function about(title: string, words: string) {
  const kind = kindOf(title) ?? kindOf(words);
  return {
    title,
    model: modelOf(title),
    category: kind?.category ?? "equipo",
    family: kind?.family ?? ("equipment" as const),
    mount: kind?.mount ?? null,
  };
}
const urls = (files: ReadonlyArray<{ url: string }>): string[] => [
  ...new Set(files.map(({ url }) => url)),
];
function sorted(files: ReadonlyArray<{ url: string; format: Format3d }>): Equipment["models"] {
  const seen = new Map(files.map(({ url, format }) => [url, { url, format }]));
  return [...seen.values()].sort((a, b) => FORMATS.indexOf(a.format) - FORMATS.indexOf(b.format));
}
