import { type Doc, emptyDoc } from "@arquiagent/plan-core";

/** La pieza sola, al centro y sin girar: así se ve y se mide de frente. */
export function onlyPiece(doc: Doc, id: string): Doc {
  const empty = emptyDoc();
  const piece = doc.equipment[id];
  if (!piece) return empty;
  const alone = { ...piece, position: { x: 0, y: 0 }, rotation: 0 };
  delete alone.attach;
  delete alone.moved_from;
  return {
    ...empty,
    equipment: { [id]: alone },
    ...(doc.finishes ? { finishes: doc.finishes } : {}),
  };
}
