import type { Dims } from "./types.ts";

export interface ReadDims {
  dims: Dims | null;
  /** La frase de donde salieron. */
  source: string | null;
  /** La página da más de un tamaño: elegir uno sería adivinar. */
  unclear: boolean;
}

type Side = keyof Dims;
const LABELS: Readonly<Record<Side, string>> = {
  w: "width|ancho|anchura|frente|larghezza|largeur|breite|largura|w",
  d: "depth|fondo|profundidad|profondità|profondita|profondeur|tiefe|profundidade|d",
  h: "height|alto|altura|altezza|hauteur|höhe|hoehe|h",
};
const NUMBER = String.raw`\d{1,3}(?:[.,\s]\d{3})(?!\d)|\d{1,5}(?:[.,]\d{1,3})?`;
const UNIT = String.raw`mm|cm|mts?|m|inches|in|"|”|″`;

/** Una medida con su nombre y su unidad: "Width750 mm", "Fondo: 78,3 cm". */
const LABELLED = new RegExp(
  String.raw`(?<![\p{L}])(${LABELS.w}|${LABELS.d}|${LABELS.h})(?![\p{L}])[\s:*|()=.\-–]{0,12}(?:(${UNIT})[\s)\]:|]{1,4})?(${NUMBER})\s*(${UNIT})?(?![\p{L}\d])`,
  "giu",
);
/** Las tres juntas, con el orden dicho: "(W x D x H) 750 x 783 x 843 mm". */
const ORDER = String.raw`(?:w|width|ancho|an|a|frente)\s*[x×*/]\s*(?:d|depth|p|f|fondo|prof(?:undidad)?)\s*[x×*/]\s*(?:h|height|al|alto|altura)`;
const TRIPLE = String.raw`(${NUMBER})\s?(?:(?:${UNIT})\s?)?[x×*]\s?(${NUMBER})\s?(?:(?:${UNIT})\s?)?[x×*]\s?(${NUMBER})\s?(${UNIT})(?![\p{L}\d])`;
const BEFORE = new RegExp(String.raw`(?<!\p{L})${ORDER}(?!\p{L})[^\d]{0,20}${TRIPLE}`, "giu");
const AFTER = new RegExp(String.raw`${TRIPLE}[^\d\p{L}]{0,6}${ORDER}(?!\p{L})`, "giu");
const MM: Readonly<Record<string, number>> = { mm: 1, cm: 10, m: 1000, mt: 1000, mts: 1000 };
/** Nada que se ponga en un recinto mide menos ni más que esto. */
const MIN = 20;
const MAX = 5000;
/** Las tres medidas van juntas en la ficha: más lejos que esto son de otra cosa. */
const TOGETHER = 220;

function toMm(raw: string, unit: string): number | null {
  const scale = MM[unit.toLowerCase()] ?? 25.4;
  const text = raw.trim();
  // En milímetros, "1.375" y "1,375" son mil. En las demás unidades son decimales.
  const number =
    scale === 1 && /^\d{1,3}[.,\s]\d{3}$/.test(text)
      ? Number(text.replace(/[.,\s]/, ""))
      : Number(text.replace(/\s/g, "").replace(",", "."));
  const mm = Math.round(number * scale);
  return Number.isFinite(mm) && mm >= MIN && mm <= MAX ? mm : null;
}

const sideOf = (label: string): Side => {
  const word = label.toLowerCase();
  if (LABELS.w.split("|").includes(word)) return "w";
  return LABELS.d.split("|").includes(word) ? "d" : "h";
};

/** Lo que viene después es de la caja o del hueco de adentro, no del producto. */
const NOT_OUTSIDE =
  /embalaje|embalad[ao]|empaque|despacho|packag|packing|packed|shipping|crated?\b|carton|imballo|verpackung|interior|internal|\binner|\binside|cavity|chamber|cámara|\bcuba\b|\bútil(?:es)?\b/i;
/** Y aquí vuelve a hablar del producto. */
const OUTSIDE = /exterior|external|outer|overall|product|producto|equipo|generales|\bnet\b|neto/i;
/** Una parte del producto: "seat height" no es el alto de la silla. */
const PART =
  /(?:seat|door|legs?|arms?|armrest|back|backrest|cord|cable|shelf|handle|base|foot|worktop|work|working|opening|clearance|table ?top|drawer|asiento|puerta|patas?|brazos?|respaldo|repisa|bandeja|cajón|cubierta)\s*$/i;
/** Otro número en la misma fila, con su unidad: una columna por modelo. */
const NEXT_VALUE = new RegExp(
  String.raw`^\s?(?:\||/|;|,|-|–|y|o|or|and)\s?(${NUMBER})\s?(${UNIT})(?![\p{L}\d])`,
  "iu",
);
/** Medidas sueltas más cerca que esto hablan del mismo producto. */
const NEARBY = 300;
const CONTEXT = 80;

/** Pulgadas redondeadas y milímetros de la misma pieza no son dos tamaños distintos. */
const alike = (a: number, b: number): boolean => Math.abs(a - b) <= 5;
const same = (a: Dims, b: Dims): boolean =>
  (["w", "d", "h"] as const).every((side) => alike(a[side], b[side]));

const TWO_SIZES = new RegExp(
  String.raw`(?<!\p{L})(?:${LABELS.w}|${LABELS.d}|${LABELS.h})(?!\p{L})[\s:*|]{1,12}\d{2,4} ?\(\d{2,4}\) ?mm`,
  "iu",
);
const UNCLEAR: ReadDims = { dims: null, source: null, unclear: true };

/**
 * Medidas de un producto en el texto de su página. Solo valen las que dicen qué son y en qué unidad:
 * lo que no está claro se pregunta, no se adivina.
 */
export function readDims(raw: string): ReadDims {
  const text = squeeze(raw);
  const found: Array<{ dims: Dims; source: string; at: number }> = [];

  for (const pattern of [BEFORE, AFTER]) {
    for (const match of text.matchAll(pattern)) {
      const [source, ...sides] = match;
      const [w, d, h] = sides.slice(0, 3).map((side) => toMm(side, sides[3] ?? ""));
      const context = text.slice(Math.max(0, match.index - CONTEXT), match.index);
      if (w && d && h && !inBox(context, false)) {
        found.push({ dims: { w, d, h }, source, at: match.index });
      }
    }
  }

  const tables = metricTables(text);
  if (tables === "unclear") return UNCLEAR;
  found.push(...tables);

  const labelled = outsideOnly(text);
  if (labelled === "unclear") return UNCLEAR;
  for (const [i, first] of labelled.entries()) {
    const group = labelled.slice(i, i + 3);
    const sides = new Map(group.map((item) => [item.side, item.mm]));
    const end = group.at(-1)?.end ?? 0;
    if (sides.size !== 3 || end - first.at > TOGETHER) continue;
    const { w, d, h } = Object.fromEntries(sides) as Record<Side, number>;
    found.push({ dims: { w, d, h }, source: text.slice(first.at, end), at: first.at });
  }

  const [first] = found;
  // "Depth 555 (621) mm": con y sin manilla, o abierta y cerrada. No se sabe cuál vale.
  if (!first) return TWO_SIZES.test(text) ? UNCLEAR : { dims: null, source: null, unclear: false };
  const other =
    found.some((item) => !same(item.dims, first.dims)) ||
    labelled.some(
      ({ side, mm, at }) => Math.abs(at - first.at) < NEARBY && !alike(mm, first.dims[side]),
    );
  return other ? UNCLEAR : { dims: first.dims, source: tidy(first.source), unclear: false };
}

/** `25 ⅞" (657 mm)`: la misma medida dos veces. Vale la métrica, que no hay que convertir. */
const INCHES_AND_MM =
  /\d{1,3}(?:[.,]\d{1,3}|[ \-–]?(?:[¼½¾⅛⅜⅝⅞]|\d{1,2}[/⁄]\d{1,2}))? ?(?:"|”|″|in\.?|inches) ?\((\d{1,4}(?:[.,]\d{1,3})?) ?(mm|cm)\)/gi;

/** Un espacio donde hay muchos: las reglas de arriba se vuelven lentas con miles de espacios seguidos. */
const squeeze = (text: string): string =>
  text
    .replace(/\s+/g, (space) => (space.includes("\n") ? "\n" : " "))
    .replace(INCHES_AND_MM, "$1 $2");

/** ¿Lo que sigue es de la caja? Manda lo último que se dijo. */
function inBox(context: string, before: boolean): boolean {
  // Solo recibe las dos expresiones fijas de este archivo.
  const last = (words: RegExp): number =>
    // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp
    Math.max(-1, ...[...context.matchAll(new RegExp(words, "gi"))].map((match) => match.index));
  const [box, outside] = [last(NOT_OUTSIDE), last(OUTSIDE)];
  return box === outside ? before : box > outside;
}

interface Labelled {
  side: Side;
  mm: number;
  at: number;
  end: number;
}

/** Medidas con nombre y unidad, sin las de la caja ni las de una parte. */
function outsideOnly(text: string): Labelled[] | "unclear" {
  const out: Labelled[] = [];
  let boxed = false;
  let last = 0;
  for (const match of text.matchAll(LABELLED)) {
    const [whole, label = "", before, raw = "", after] = match;
    const at = match.index;
    const end = at + whole.length;
    const gap = text.slice(Math.max(last, at - CONTEXT), at);
    boxed = inBox(gap, boxed && at - last < CONTEXT);
    last = end;
    const unit = after ?? before;
    const mm = unit === undefined ? null : toMm(raw, unit);
    if (mm === null || boxed || PART.test(gap)) continue;
    const next = NEXT_VALUE.exec(text.slice(end, end + 40));
    const second = next ? toMm(next[1] ?? "", next[2] ?? "") : null;
    if (second !== null && !alike(second, mm)) return "unclear";
    out.push({ side: sideOf(label), mm, at, end });
  }
  return out;
}

const tidy = (text: string): string =>
  text
    .replace(/[\s|*]+/g, " ")
    .trim()
    .slice(0, 400);

/** Unidad de una columna según su título. null: no es una columna métrica o no se sabe. */
function unitOf(title: string): "mm" | "cm" | "metric" | null {
  if (/\bmm\b|milímetros|millimet/i.test(title)) return "mm";
  if (/\bcm\b|centímetros|centimet/i.test(title)) return "cm";
  return /^(?:metric|métric[ao])(?!.*\()/i.test(title) ? "metric" : null;
}

/** La raya bajo el encabezado de una tabla. */
const RULE = /^\s*\|[\s:|-]*-[\s:|-]*$/;

/** Tablas con la unidad en el título de la columna y no en cada número. */
function metricTables(text: string): Array<{ dims: Dims; source: string; at: number }> | "unclear" {
  const out: Array<{ dims: Dims; source: string; at: number }> = [];
  let table: string[][] = [];
  let before = "";
  for (const line of text
    .split("\n")
    // Dos tablas seguidas quedan pegadas: cada encabezado empieza una nueva.
    .flatMap((item, i, all) => (RULE.test(all[i + 1] ?? "") ? ["", item] : [item]))
    .concat("")) {
    if (line.trim().startsWith("|")) {
      table.push(
        line
          .trim()
          .split("|")
          .slice(1, -1)
          .map((cell) => cell.trim()),
      );
      continue;
    }
    const [head = [], ...rows] = table;
    if (!inBox(`${before} ${head.join(" ")}`, false)) {
      for (const [column, title] of head.entries()) {
        const unit = column === 0 ? null : unitOf(title);
        const read = unit && columnDims(rows, column, unit);
        // Lejos de todo: el resto del texto no la contradice.
        if (read) out.push({ ...read, at: -Infinity });
      }
    }
    const [first] = out;
    if (first && out.some((item) => !same(item.dims, first.dims))) return "unclear";
    table = [];
    if (line.trim() !== "") before = line.slice(-CONTEXT);
  }
  return out;
}

function columnDims(
  rows: readonly string[][],
  column: number,
  unit: "mm" | "cm" | "metric",
): { dims: Dims; source: string } | null {
  const sides: Partial<Record<Side, number>> = {};
  let source = "";
  for (const row of rows) {
    const label = (row[0] ?? "").toLowerCase();
    const side = (["w", "d", "h"] as const).find((key) => LABELS[key].split("|").includes(label));
    const value = row[column] ?? "";
    if (!side || sides[side] !== undefined) continue;
    if (!/^(?:\d{1,4}(?:[.,]\d)?|\d[.,\s]\d{3})$/.test(value)) return null;
    const mm = toMm(value, unit === "cm" ? "cm" : "mm");
    // "Metric" a secas puede ser centímetros: con números chicos no se sabe.
    if (mm === null || (unit === "metric" && mm < 200)) return null;
    sides[side] = mm;
    source += ` ${label} ${value} ${unit === "cm" ? "cm" : "mm"}`;
  }
  const { w, d, h } = sides;
  return w && d && h ? { dims: { w, d, h }, source } : null;
}
