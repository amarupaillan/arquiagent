import { type Doc, type Drawing, planDrawing } from "@arquiagent/plan-core";

const known = new WeakMap<Doc, Drawing>();

/**
 * El dibujo de un plano, calculado una sola vez. Acomodar los nombres es lo caro, y la mesa pide el
 * mismo plano varias veces: el de ahora y el guardado casi siempre son el mismo. Los planos de la
 * pantalla no se cambian por dentro: cada cambio trae otro.
 */
export function drawingOf(doc: Doc): Drawing {
  const before = known.get(doc);
  if (before) return before;
  const drawing = planDrawing(doc);
  known.set(doc, drawing);
  return drawing;
}
