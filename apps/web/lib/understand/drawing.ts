import type { Doc } from "@arquiagent/plan-core";
import { drawnNotes, pieceParts } from "@arquiagent/scene-core";

import type { Drawing } from "./component.ts";

/** Único punto de unión con quien dibuja las piezas, que vive en `scene-core`. */
export const planDrawingOf: Drawing = {
  parts: (doc, id) => pieceParts(doc as unknown as Doc, id),
  notes: (doc, id) => drawnNotes(doc as unknown as Doc, id),
};
