import type { Doc } from "@arquiagent/plan-core";

/** ¿Hay algo que mostrar? Una versión en blanco no tiene plano ni maqueta. */
export const hasPieces = (doc: Doc): boolean =>
  Object.keys(doc.walls).length > 0 || Object.keys(doc.equipment).length > 0;
