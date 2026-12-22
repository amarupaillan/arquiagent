import type { Doc } from "@arquiagent/plan-core";

import type { Question } from "./reply.ts";

/** Cómo se nombran las cosas del plano al hablarle al arquitecto. */

export function metres(mm: number): string {
  return `${(mm / 1000).toLocaleString("es-CL", { minimumFractionDigits: 2, maximumFractionDigits: 3 })} m`;
}

export const isFlat = (wall: Doc["walls"][string]): boolean =>
  Math.abs(wall.b.x - wall.a.x) >= Math.abs(wall.b.y - wall.a.y);

/** "del muro de abajo", como se ve en la pantalla. */
export function wallPlace(doc: Doc, wallId: string): string {
  const wall = doc.walls[wallId];
  if (wall === undefined) return "de un muro";
  const axis = isFlat(wall) ? "y" : "x";
  const middle = (item: Doc["walls"][string]): number => (item.a[axis] + item.b[axis]) / 2;
  const all = Object.values(doc.walls).flatMap((item) => [item.a[axis], item.b[axis]]);
  const [near, far] = [Math.min(...all), Math.max(...all)];
  if (Math.abs(middle(wall) - near) <= wall.thickness) {
    return axis === "y" ? "del muro de arriba" : "del muro de la izquierda";
  }
  if (Math.abs(middle(wall) - far) <= wall.thickness) {
    return axis === "y" ? "del muro de abajo" : "del muro de la derecha";
  }
  return "de un muro de adentro";
}

export const spoken = (question: Question): string =>
  [question.text, ...question.options].join(" ");

/** "90 cm" o "1,20 m". */
export const short = (mm: number): string =>
  mm < 1000 ? `${(mm / 10).toLocaleString("es-CL", { maximumFractionDigits: 1 })} cm` : metres(mm);

/** Pregunta por el sentido de una puerta, con las cuatro formas de abrir. */
export function swingQuestion(doc: Doc, door: Doc["openings"][string]): Question {
  const wall = doc.walls[door.wall_id];
  const flat = wall !== undefined && isFlat(wall);
  const sides = flat ? ["arriba", "abajo"] : ["la derecha", "la izquierda"];
  const hinges = flat ? ["a la izquierda", "a la derecha"] : ["arriba", "abajo"];
  return {
    text: `¿Hacia dónde abre la puerta de ${short(door.width)} ${wallPlace(doc, door.wall_id)}?`,
    options: sides.flatMap((side) => hinges.map((hinge) => `Hacia ${side}, bisagra ${hinge}`)),
  };
}

/** Aviso de un número que se leyó con dudas. */
export const doubtNotice = (item: { text: string; what: string }): string =>
  `Revise «${item.text}» (${item.what}): la letra me dejó dudas.`;
