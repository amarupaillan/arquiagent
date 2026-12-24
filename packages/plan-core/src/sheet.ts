import type { Doc } from "./doc.ts";
import { type Drawing, draftDrawing, labelDrawing } from "./drawing.ts";
import { PAPER_EFFORT } from "./labels.ts";

/** Medidas del papel en mm, con el origen abajo a la izquierda, como en cualquier programa CAD. */
export interface Sheet {
  paper: { name: "A4" | "A3"; width: number; height: number };
  /** Denominador de la escala: 50 es 1:50. */
  scale: number;
  /** Parte del papel donde va el plano. */
  window: { x: number; y: number; width: number; height: number };
  /** Borde del papel sin dibujo y alto de la franja de abajo con los datos. */
  margin: number;
  title_height: number;
  drawing: Drawing;
}

const PAPERS = {
  A4: { name: "A4", width: 297, height: 210 },
  A3: { name: "A3", width: 420, height: 297 },
} as const;
const MARGIN = 10;
const TITLE_HEIGHT = 20;
/** Franja sobre la viñeta para la regla gráfica y la simbología. */
const LEGEND_HEIGHT = 10;
/** Alto de letra en el papel. Con 3,5 mm las mayúsculas miden unos 2,5 mm. */
const TEXT_ON_PAPER = 3.5;
/** Con menos de 2 mm de mayúscula no se lee impreso. La mayúscula mide un 70 % de la letra. */
const MIN_TEXT_ON_PAPER = 2 / 0.7;

/** Escalas normales de arquitectura, de la que más muestra a la que más cabe. */
const OPTIONS: ReadonlyArray<readonly [keyof typeof PAPERS, number]> = [
  ["A4", 20],
  ["A4", 25],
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

/** Cuántas escalas se acomodan a fondo. Con dos alcanza: si algo se salió, en la siguiente cabe. */
const CAREFUL_TRIES = 2;

/** Elige el papel y la escala más grande en que cabe el plano con sus cotas. */
export function planSheet(doc: Doc): Sheet {
  let careful = 0;
  for (const [name, scale] of OPTIONS) {
    const paper = PAPERS[name];
    const window = {
      x: MARGIN,
      y: MARGIN + TITLE_HEIGHT + LEGEND_HEIGHT,
      width: paper.width - 2 * MARGIN,
      height: paper.height - 2 * MARGIN - TITLE_HEIGHT - LEGEND_HEIGHT,
    };
    const options = { textMm: TEXT_ON_PAPER * scale, minTextMm: MIN_TEXT_ON_PAPER * scale };
    const fits = ({ bounds }: Pick<Drawing, "bounds">): boolean =>
      bounds.max_x - bounds.min_x <= window.width * scale &&
      bounds.max_y - bounds.min_y <= window.height * scale;
    // Acomodar los nombres es lo caro: solo donde el resto ya cabe.
    const draft = draftDrawing(doc, options);
    if (!fits(draft)) continue;
    // Primero rápido, para descartar la escala; a fondo solo donde ya cupo.
    let drawing = labelDrawing(draft, options);
    if (!fits(drawing)) continue;
    if (careful < CAREFUL_TRIES) {
      careful += 1;
      drawing = labelDrawing(draft, { ...options, effort: PAPER_EFFORT });
      if (!fits(drawing)) continue;
    }
    return { paper, scale, window, margin: MARGIN, title_height: TITLE_HEIGHT, drawing };
  }
  throw new RangeError("el plano no cabe en ninguna escala");
}
