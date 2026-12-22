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
const TRIPLE = String.raw`(${NUMBER})\s*(?:${UNIT})?\s*[x×*]\s*(${NUMBER})\s*(?:${UNIT})?\s*[x×*]\s*(${NUMBER})\s*(${UNIT})`;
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

/**
 * Medidas de un producto en el texto de su página. Solo valen las que dicen qué son y en qué unidad:
 * lo que no está claro se pregunta, no se adivina.
 */
export function readDims(text: string): ReadDims {
  const found: Array<{ dims: Dims; source: string }> = [];
  const add = (w: number | null, d: number | null, h: number | null, source: string): void => {
    if (w !== null && d !== null && h !== null) found.push({ dims: { w, d, h }, source });
  };

  for (const pattern of [BEFORE, AFTER]) {
    for (const [source, w = "", d = "", h = "", unit = ""] of text.matchAll(pattern)) {
      add(toMm(w, unit), toMm(d, unit), toMm(h, unit), source);
    }
  }
  for (const row of metricTables(text)) add(row.w, row.d, row.h, row.source);

  const labelled = [...text.matchAll(LABELLED)].flatMap((match) => {
    const [whole, label = "", before, raw = "", after] = match;
    const unit = after ?? before;
    const mm = unit === undefined ? null : toMm(raw, unit);
    return mm === null
      ? []
      : [{ side: sideOf(label), mm, at: match.index, end: match.index + whole.length }];
  });
  for (const [i, first] of labelled.entries()) {
    const group = labelled.slice(i, i + 3);
    const sides = new Map(group.map((item) => [item.side, item.mm]));
    const end = group.at(-1)?.end ?? 0;
    if (sides.size !== 3 || end - first.at > TOGETHER) continue;
    const { w, d, h } = Object.fromEntries(sides) as Record<Side, number>;
    add(w, d, h, text.slice(first.at, end));
  }

  const [first] = found;
  if (!first) return { dims: null, source: null, unclear: false };
  // Pulgadas redondeadas y milímetros de la misma pieza no son dos tamaños distintos.
  const same = (a: Dims, b: Dims): boolean =>
    (["w", "d", "h"] as const).every((side) => Math.abs(a[side] - b[side]) <= 5);
  if (found.some((item) => !same(item.dims, first.dims))) {
    return { dims: null, source: null, unclear: true };
  }
  return { dims: first.dims, source: tidy(first.source), unclear: false };
}

const tidy = (text: string): string =>
  text
    .replace(/[\s|*]+/g, " ")
    .trim()
    .slice(0, 400);

/** Tabla con una columna en milímetros: la unidad está en el título y no en cada número. */
function metricTables(
  text: string,
): Array<{ w: number | null; d: number | null; h: number | null; source: string }> {
  const out: ReturnType<typeof metricTables> = [];
  const cells = (line: string): string[] =>
    line
      .split("|")
      .slice(1, -1)
      .map((cell) => cell.trim());
  let column = -1;
  let seen: Partial<Record<Side, number | null>> = {};
  let source = "";
  for (const line of [...text.split("\n"), ""]) {
    if (!line.trim().startsWith("|")) {
      if (column >= 0 && (seen.w ?? seen.d ?? seen.h) !== undefined) {
        out.push({ w: seen.w ?? null, d: seen.d ?? null, h: seen.h ?? null, source });
      }
      column = -1;
      seen = {};
      source = "";
      continue;
    }
    const row = cells(line);
    if (column < 0) {
      column = row.findIndex((cell, i) => i > 0 && /^(metric|métrico|mm|milímetros)\b/i.test(cell));
      continue;
    }
    const label = (row[0] ?? "").toLowerCase();
    const side = (["w", "d", "h"] as const).find((key) => LABELS[key].split("|").includes(label));
    const value = row[column] ?? "";
    // Un número con decimales chicos en una columna métrica está en metros o en otra cosa.
    if (!side || seen[side] !== undefined || !/^\d{2,4}$|^\d[.,]\d{3}$/.test(value)) continue;
    seen[side] = toMm(value, "mm");
    source += ` ${label} ${value} mm`;
  }
  return out;
}
