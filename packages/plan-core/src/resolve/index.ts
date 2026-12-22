import type { Command, Resolved, View } from "@arquiagent/plan-contract";

import type { Doc } from "../doc.ts";

/**
 * Convierte una orden relativa ("córrela 50 a la derecha") en operaciones exactas, en una pregunta
 * o en un error que se le puede mostrar a la persona. Nunca adivina y no modifica `doc`.
 */
export function resolveCommand(doc: Doc, command: Command, view: View): Resolved {
  void doc;
  void view;
  return { kind: "error", message: `Todavía no sé hacer eso (${command.verb}).` };
}
