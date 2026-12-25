import { classifyEquipment, type Doc } from "@arquiagent/plan-core";
import { drawnNotes, type PartInfo, pieceParts } from "@arquiagent/scene-core";

import type { Drawing } from "./component.ts";

/** Lo que un mesón o un lavafondos puede llevar y no trae puesto. */
const OPTIONAL: ReadonlySet<string> = new Set(["leg", "splashback"]);

/** Único punto de unión con quien dibuja las piezas, que vive en `scene-core`. */
export const planDrawingOf: Drawing = {
  parts: (doc, id) => {
    const plan = doc as unknown as Doc;
    const parts = pieceParts(plan, id);
    return [...parts, ...missingParts(plan, id, parts)];
  },
  notes: (doc, id) => drawnNotes(doc as unknown as Doc, id),
};

/**
 * El dibujo solo trae lo que está. Las patas y el respaldo que faltan se agregan como sacados: si no,
 * "ponle respaldo" parece pedir una parte que la pieza no puede llevar.
 */
function missingParts(doc: Doc, id: string, drawn: readonly PartInfo[]): PartInfo[] {
  const piece = Object.hasOwn(doc.equipment, id) ? doc.equipment[id] : undefined;
  if (!piece || !["counter", "sink"].includes(classifyEquipment(piece))) return [];
  const { stand: _stand, ...build } = piece.build ?? {};
  const whole = { ...piece, build: { ...build, splashback: true } };
  const here = new Set(drawn.map(({ group }) => group));
  return pieceParts({ ...doc, equipment: { ...doc.equipment, [id]: whole } }, id)
    .filter(({ group }) => OPTIONAL.has(group) && !here.has(group))
    .map((part) => ({ ...part, hidden: true }));
}
