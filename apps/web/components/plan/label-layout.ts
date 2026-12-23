import type { Drawing } from "@arquiagent/plan-core";
// Solo las etiquetas: el paquete completo llevaría sus validadores al navegador.
import {
  type DimText,
  type DrawingLabel,
  placeDims,
  placeLabels,
  textWidth,
} from "@arquiagent/plan-core/labels";

import { metres } from "./format";

/**
 * Nombres de los equipos en la pantalla: siempre legibles y sin taparse.
 *
 * El lugar lo elige `placeLabels` de `plan-core`, el mismo que usan el PDF y el DXF. Lo único propio
 * de la pantalla es el alto de la letra: con el plano entero a la vista, la del papel queda de 8 o
 * 9 px. Aquí se vuelve a acomodar todo con la letra que se lee en píxeles, sin tocar el plano.
 */

export interface PlacedLabel extends DrawingLabel {
  id: string;
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** La pantalla dibuja las cotas y los recintos un poco más chicos que el mínimo de los nombres. */
const OTHER_TEXT = 0.92;

/** Holgura que ya trae `minSize` (ver `minTextMm` en `sheet.tsx`). */
const SLACK = 1.08;

/** Lo último que se calculó de cada plano: al escribir un mensaje se vuelve a dibujar todo. */
const known = new WeakMap<Drawing, { minSize: number; texts: PlanTexts }>();

export interface PlanTexts {
  labels: PlacedLabel[];
  /** El número de cada cota, en el orden de `drawing.dims`. */
  dims: DimText[];
}

/** Un nombre por equipo, con letra de `minSize` mm o más. */
export const layoutLabels = (drawing: Drawing, minSize: number): PlacedLabel[] =>
  layoutTexts(drawing, minSize).labels;

/**
 * Nombres y números de las cotas con letra de `minSize` mm o más. Sin mínimo (0) quedan donde los
 * puso `plan-core` para el papel.
 */
export function layoutTexts(drawing: Drawing, minSize: number): PlanTexts {
  const last = known.get(drawing);
  if (last?.minSize === minSize) return last.texts;
  let texts = place(drawing, minSize);
  // Un nombre que sale de los límites achica todo el dibujo, y la letra con él: se compensa.
  for (let tries = 0; tries < 4 && minSize > 0; tries += 1) {
    const needed = (minSize * growth(drawing, texts.labels)) / SLACK;
    if (texts.labels.every((label) => label.size >= needed)) break;
    texts = place(drawing, needed * 1.02);
  }
  known.set(drawing, { minSize, texts });
  return texts;
}

/** Cuánto más grande queda el dibujo con sus nombres, en el sentido en que más creció. */
function growth({ bounds: b }: Drawing, labels: readonly PlacedLabel[]): number {
  const boxes = labels.map(labelBox);
  const pad = Math.max(0, ...labels.map((label) => label.size * 0.3));
  const width =
    Math.max(b.max_x, ...boxes.map((box) => box.x1 + pad)) -
    Math.min(b.min_x, ...boxes.map((box) => box.x0 - pad));
  const height =
    Math.max(b.max_y, ...boxes.map((box) => box.y1 + pad)) -
    Math.min(b.min_y, ...boxes.map((box) => box.y0 - pad));
  return Math.max(width / (b.max_x - b.min_x), height / (b.max_y - b.min_y));
}

/** Con más equipos que estos, los nombres que no caben se guardan hasta que la persona se acerque. */
const MANY = 30;
/** Un equipo más angosto que esto, en altos de letra, no tiene cómo llevar su nombre adentro. */
const NARROW = 1.5;

/**
 * ¿Se le pone el nombre con esta letra? En un plano chico, siempre. En uno grande visto entero, los
 * nombres ocuparían más que el plano y lo achicarían hasta que no se vea.
 */
export function isNamed(drawing: Drawing, minSize: number): (item: Equipment) => boolean {
  const all = drawing.equipment.filter((item) => item.label.trim() !== "");
  if (minSize === 0 || all.length <= MANY) return () => true;
  return ({ polygon }) => {
    const sides = polygon.map((p, i) => lengthOf(p, polygon[(i + 1) % polygon.length] ?? p));
    return Math.min(...sides) >= minSize * NARROW;
  };
}

type Equipment = Drawing["equipment"][number];
type Point = Equipment["polygon"][number];
const lengthOf = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

function place(drawing: Drawing, minSize: number): PlanTexts {
  const named = isNamed(drawing, minSize);
  const big = minSize > 0 && drawing.equipment.length > MANY;
  // Un número más largo que su propia cota se queda del tamaño del papel: agrandado pisa a los demás.
  const dims = screenDims(drawing, minSize * OTHER_TEXT).map((text, index) => {
    const dim = drawing.dims[index];
    if (!big || !dim) return text;
    const fits = textWidth(metres(dim.value)) * text.size <= lengthOf(dim.line_a, dim.line_b);
    return fits ? text : dim.text;
  });
  const placed =
    minSize > 0
      ? placeLabels(
          {
            ...drawing,
            equipment: drawing.equipment.map((item) =>
              named(item) ? item : { ...item, label: "" },
            ),
            dims: drawing.dims.map((dim, index) => ({ ...dim, text: dims[index] })),
          },
          {
            label: Math.max(drawing.text_mm * 0.9, minSize),
            min: minSize,
            note: Math.max(drawing.text_mm, minSize * OTHER_TEXT),
          },
        )
      : drawing.equipment.map((item) => item.text);
  const labels = drawing.equipment.flatMap((item, index) => {
    const label = placed[index];
    return label && label.lines.length > 0 ? [{ ...label, id: item.id }] : [];
  });
  return { labels, dims };
}

/** Si la letra del papel ya se lee, las cotas quedan igual que en el PDF. */
function screenDims(drawing: Drawing, min: number): DimText[] {
  const own = drawing.dims.map((dim) => dim.text);
  if (own.every((text) => text.size >= min)) return own;
  return placeDims(drawing.dims, Math.max(drawing.text_mm, min), min);
}

/** Lo que ocupa un nombre con su línea guía. Un texto girado ocupa a lo alto. */
export function labelBox(label: PlacedLabel): Box {
  const width = Math.max(...label.lines.map(textWidth)) * label.size;
  const height = label.lines.length * label.size * 1.15;
  const angle = (label.angle * Math.PI) / 180;
  const [cos, sin] = [Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle))];
  const [halfX, halfY] = [(width * cos + height * sin) / 2, (width * sin + height * cos) / 2];
  const ends = label.leader ?? [];
  return {
    x0: Math.min(label.at.x - halfX, ...ends.map((p) => p.x)),
    y0: Math.min(label.at.y - halfY, ...ends.map((p) => p.y)),
    x1: Math.max(label.at.x + halfX, ...ends.map((p) => p.x)),
    y1: Math.max(label.at.y + halfY, ...ends.map((p) => p.y)),
  };
}
