import type { PlanDoc } from "@arquiagent/plan-contract";
import { textWidth } from "@arquiagent/plan-core";

import { planSolids } from "../solids.ts";
import { ownPieces } from "./component.ts";
import { componentRaw, componentViews, type RawComponent } from "./fabrication.ts";
import type { Drawing, Unit } from "./types.ts";
import {
  annotate,
  type Item,
  keyDrawing,
  type RawView,
  type SectionLine,
  sectionRaw,
  usesAbout,
  type WallView,
  wallRaw,
  wallViews,
} from "./walls.ts";

/** A drawing on the paper. Millimetres of paper, from the lower left corner, as any CAD program does. */
export interface PageView {
  readonly title?: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly unit: Unit;
  readonly drawing: Drawing;
}

export interface Table {
  readonly x: number;
  /** Upper edge. */
  readonly y: number;
  readonly row_height: number;
  readonly size: number;
  readonly columns: readonly { readonly title: string; readonly width: number }[];
  readonly rows: readonly (readonly string[])[];
}

/** One sheet of paper, with everything in its place: the screen, the DXF and the PDF only draw it. */
export interface Page {
  /** Stable, to ask for this one alone. */
  readonly id: string;
  readonly name: string;
  readonly paper: { readonly name: "A4" | "A3"; readonly width: number; readonly height: number };
  readonly scale: number;
  readonly margin: number;
  readonly title_height: number;
  readonly views: readonly PageView[];
  readonly tables: readonly Table[];
  readonly notes: readonly string[];
  /** Something that has to be seen before using the sheet. */
  readonly warning?: string;
}

const PAPERS = {
  A4: { name: "A4", width: 297, height: 210 },
  A3: { name: "A3", width: 420, height: 297 },
} as const;
const MARGIN = 10;
const TITLE = 20;
/** Strip over the title for the ruler and the notes. */
const LEGEND = 10;
/** Height of the letters on the paper. */
const TEXT = 3.5;
const ROW = 4.8;
const GAP = 6;

type Option = readonly [keyof typeof PAPERS, number];
const VIEW_SCALES: readonly Option[] = [
  ["A4", 20],
  ["A4", 25],
  ["A3", 20],
  ["A3", 25],
  ["A4", 50],
  ["A3", 50],
  ["A3", 75],
  ["A3", 100],
  ["A3", 125],
  ["A3", 150],
  ["A3", 200],
  ["A3", 250],
  ["A3", 500],
  ["A3", 1000],
];
const PART_SCALES: readonly Option[] = [
  ["A4", 5],
  ["A4", 10],
  ["A3", 10],
  ["A4", 20],
  ["A3", 20],
  ["A3", 25],
  ["A3", 50],
  ["A3", 100],
  // Nothing real is this big, but a measure with one zero too many must not lose the whole set.
  ["A3", 200],
  ["A3", 500],
];

const wide = ({ bounds }: Drawing): number => bounds.max_x - bounds.min_x;
const tall = ({ bounds }: Drawing): number => bounds.max_y - bounds.min_y;

const NOTE_M = "Cotas en metros. Equipos referenciales, por confirmar con ficha técnica.";
const NOTE_ZERO = {
  elevation: "Alturas desde el piso del recinto.",
  section: "Alturas desde el nivel ±0,00 del plano, no desde el piso de cada recinto.",
} as const;
const NOTE_LIST = "La lista sigue en otra hoja del PDF.";
/** Rows of the list that go with the drawing, and on a sheet of their own. */
const FIRST_ROWS = 36;
const MORE_ROWS = 80;
const NOTE_ABOUT = "≈ es una medida supuesta: hay que confirmarla.";

/** One page for each wall. */
export function elevationPages(plan: PlanDoc, only?: string): Page[] {
  const views = wallViews(plan);
  const wanted = views.filter((v) => only === undefined || v.id === only);
  if (wanted.length === 0) return [];
  const { solids } = planSolids(plan);
  return wanted.flatMap((view) =>
    viewPages(wallRaw(plan, view, solids), {
      id: view.id,
      name: `Elevación ${view.letter}${view.space === undefined ? "" : ` · ${view.space}`}`,
      key: (size) => keyDrawing(plan, views, { view: view.id }, size),
    }),
  );
}

/** Empty: the line does not go through anything. */
export function sectionPages(plan: PlanDoc, line: SectionLine): Page[] {
  const raw = sectionRaw(plan, line);
  if (raw === undefined) return [];
  return viewPages(raw, {
    id: "corte",
    name: "Corte A-A",
    key: (size) => keyDrawing(plan, [], { section: line }, size),
  });
}

/** The drawing with its list, and as many sheets as the rest of a long list needs. */
function viewPages(
  raw: RawView,
  about: { id: string; name: string; key: (size: number) => Drawing },
): Page[] {
  const steps = raw.clear.some((c) => c.floor !== 0);
  for (const [name, scale] of VIEW_SCALES) {
    const paper = PAPERS[name];
    const { drawing, items } = annotate(raw, TEXT * scale);
    const inner = paper.width - 2 * MARGIN;
    const keyWidth = name === "A4" ? 62 : 80;
    const list = itemTables(items.slice(0, FIRST_ROWS), inner - keyWidth - GAP);
    const strip = Math.max(38, list.height);
    const bottom = MARGIN + TITLE + LEGEND;
    const room = paper.height - MARGIN - bottom - strip - 2 * GAP;
    const [w, h] = [wide(drawing) / scale, tall(drawing) / scale];
    if (w > inner - 4 || h > room) continue;
    const middle = bottom + strip + GAP + room / 2;
    const assumed = usesAbout(drawing, items);
    const first: Page = {
      id: about.id,
      name: about.name,
      paper,
      scale,
      margin: MARGIN,
      title_height: TITLE,
      views: [
        placed(drawing, scale, "m", paper.width / 2, middle),
        keyView(about.key, paper.width - MARGIN - keyWidth, bottom + 1, keyWidth - 3, strip - 2),
      ],
      tables: list.tables.map((t) => ({ ...t, x: MARGIN + 4 + t.x, y: bottom + strip })),
      notes: [
        NOTE_M,
        ...(steps ? [NOTE_ZERO[raw.kind]] : []),
        ...(assumed ? [NOTE_ABOUT] : []),
        ...(items.length > FIRST_ROWS ? [NOTE_LIST] : []),
      ],
    };
    return [first, ...restOfList(items.slice(FIRST_ROWS), first)];
  }
  throw new RangeError("la vista no cabe en ninguna escala");
}

function restOfList(items: readonly Item[], first: Page): Page[] {
  if (items.length === 0) return [];
  const paper = PAPERS.A3;
  const { tables } = itemTables(items.slice(0, MORE_ROWS), paper.width - 2 * MARGIN);
  const page: Page = {
    ...first,
    name: `${first.name} · lista`,
    paper,
    views: [],
    tables: tables.map((t) => ({ ...t, x: MARGIN + 4 + t.x, y: paper.height - MARGIN - 4 })),
    notes: first.notes.filter((note) => note !== NOTE_LIST),
  };
  return [page, ...restOfList(items.slice(MORE_ROWS), first)];
}

const placed = (
  drawing: Drawing,
  scale: number,
  unit: Unit,
  cx: number,
  cy: number,
  title?: string,
): PageView => {
  const [width, height] = [wide(drawing) / scale, tall(drawing) / scale];
  return {
    ...(title === undefined ? {} : { title }),
    x: cx - width / 2,
    y: cy - height / 2,
    width,
    height,
    scale,
    unit,
    drawing,
  };
};

/** As big as it fits: it has no scale of its own. */
function keyView(
  key: (size: number) => Drawing,
  x: number,
  y: number,
  width: number,
  height: number,
): PageView {
  let scale = 10;
  for (let i = 0; i < 4; i += 1) {
    const drawing = key(TEXT * scale);
    scale *= Math.max(wide(drawing) / scale / width, tall(drawing) / scale / height);
  }
  const drawing = key(TEXT * scale);
  const fit = Math.max(scale, wide(drawing) / width, tall(drawing) / height);
  return placed(drawing, fit, "m", x + width / 2, y + height / 2);
}

/** The list in one or two columns, whichever is lower. */
function itemTables(items: readonly Item[], width: number): { tables: Table[]; height: number } {
  if (items.length === 0) return { tables: [], height: 0 };
  const halves = items.length > 6 && width > 180 ? 2 : 1;
  const each = Math.ceil(items.length / halves);
  const own = (width - GAP * (halves - 1)) / halves - 4;
  const [n, size, base] = [8, 48, 18];
  const columns = [
    { title: "N°", width: n },
    { title: "Qué es", width: Math.min(90, own - n - size - base) },
    { title: "Ancho × fondo × alto", width: size },
    { title: "Base", width: base },
  ];
  return {
    height: (each + 1) * ROW + 2,
    tables: Array.from({ length: halves }, (_, i) =>
      table(
        i * (own + GAP),
        columns,
        items.slice(i * each, (i + 1) * each).map((r) => [r.n, r.name, r.size, r.base]),
      ),
    ),
  };
}

const table = (x: number, columns: Table["columns"], rows: readonly string[][]): Table => ({
  x,
  y: 0,
  row_height: ROW,
  size: 3,
  columns,
  rows: rows.map((row) => row.map((cell, i) => fitted(cell, (columns[i]?.width ?? 0) - 2, 3))),
});

/** Cuts what does not fit in its column, and says so. */
function fitted(text: string, width: number, size: number): string {
  if (textWidth(text) * size <= width) return text;
  let short = text;
  while (short.length > 1 && textWidth(`${short}…`) * size > width) short = short.slice(0, -1);
  return `${short.trimEnd()}…`;
}

/** One page for each piece of our own. */
export function fabricationPages(plan: PlanDoc, only?: string): Page[] {
  return ownPieces(plan)
    .filter((eq) => only === undefined || eq.id === only)
    .flatMap((eq) => {
      const raw = componentRaw(plan, eq.id);
      return raw ? [componentPage(raw)] : [];
    });
}

function componentPage(raw: RawComponent): Page {
  const { component, rows } = raw;
  for (const [name, scale] of PART_SCALES) {
    const paper = PAPERS[name];
    const { front, side, top } = componentViews(raw, TEXT * scale);
    const listWidth = name === "A4" ? 112 : 130;
    const height = (rows.length + 1) * ROW;
    const bottom = MARGIN + TITLE + LEGEND;
    const ceiling = paper.height - MARGIN;
    const label = 6;
    const [fw, fh, sw, sh, tw, th] = [front, side, top].flatMap((v) => [
      wide(v) / scale,
      tall(v) / scale,
    ]) as [number, number, number, number, number, number];
    // Front and top share the middle of the piece; front and side share the floor.
    const leftOf = (v: Drawing): number => -v.bounds.min_x / scale;
    const half = Math.max(leftOf(front), leftOf(top));
    const column = half + Math.max(fw - leftOf(front), tw - leftOf(top));
    const upper = Math.max(fh, sh);
    const free = paper.width - 2 * MARGIN - 2 * GAP;
    const beside = column + GAP + sw + GAP + listWidth <= free;
    // A long piece leaves room for the list only under the side view.
    if (!beside && column + GAP + Math.max(sw, listWidth) > free) continue;
    const under = ceiling - bottom - GAP;
    const used = upper + 2 * label + th + GAP;
    if (used > under || (beside ? height : upper + 2 * label + GAP + height) > under) continue;
    const spare = (under - used) / 3;
    const floor =
      ceiling - GAP / 2 - label - spare - Math.max(-front.bounds.min_y, -side.bounds.min_y) / scale;
    const x0 = MARGIN + GAP + half;
    const at = (v: Drawing, ox: number, oy: number, title: string): PageView => ({
      title,
      x: ox + v.bounds.min_x / scale,
      y: oy - v.bounds.max_y / scale,
      width: wide(v) / scale,
      height: tall(v) / scale,
      scale,
      unit: "mm",
      drawing: v,
    });
    const topY = bottom + spare + GAP / 2 + top.bounds.max_y / scale;
    const sideX = MARGIN + GAP + column + GAP;
    const [n, count, size, material] = [8, 11, 40, listWidth - 8 - 11 - 40 - 27];
    return {
      id: component.id,
      name: `Fabricación · ${component.name}`,
      paper,
      scale,
      margin: MARGIN,
      title_height: TITLE,
      views: [
        at(front, x0, floor, "Frente"),
        at(side, sideX - side.bounds.min_x / scale, floor, "Costado izquierdo"),
        at(top, x0, topY, "Planta"),
      ],
      tables: [
        {
          ...table(
            paper.width - MARGIN - listWidth - 3,
            [
              { title: "N°", width: n },
              { title: "Pieza", width: 27 },
              { title: "Cant.", width: count },
              { title: "Medidas (mm)", width: size },
              { title: "Material", width: material },
            ],
            rows.map((r) => [r.n, r.name, String(r.count), r.size, r.material]),
          ),
          y: beside ? ceiling - 4 : bottom + height + 3,
        },
      ],
      notes: [
        `Cotas en milímetros.${component.base_z === undefined ? "" : ` Va a ${component.base_assumed ? "≈ " : ""}${component.base_z} mm del piso.`}`,
        ...(component.missing.length > 0 ? [NOTE_ABOUT] : []),
      ],
      ...(component.missing.length > 0
        ? { warning: `NO FABRICAR TODAVÍA. Falta confirmar ${listed(component.missing)}.` }
        : {}),
    };
  }
  throw new RangeError("la pieza no cabe en ninguna escala");
}

const listed = (all: readonly string[]): string =>
  all.length < 2 ? (all[0] ?? "") : `${all.slice(0, -1).join(", ")} y ${all.at(-1)}`;

export type { WallView };
