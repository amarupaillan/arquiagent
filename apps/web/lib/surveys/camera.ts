import type { Doc } from "@arquiagent/plan-core";

/** ¿Lo calculó la cámara? Es lo único de un levantamiento que queda supuesto y con su error. */
export const isCamera = (fact: Doc["facts"][string] | undefined): boolean =>
  fact?.source === "survey" && fact.sure === "assumed" && fact.error_mm !== undefined;

export const hasCamera = (doc: Doc): boolean => Object.values(doc.facts).some(isCamera);
