import { plain } from "./kinds.ts";
import type { Doc } from "./doc.ts";

/** Sillas, mesas y plantas: están en el plano, pero no se compran como equipos de la cocina. */
const FURNITURE =
  /^(?:sill(?:a|on|in)|sofa|mesa|mesita|banc[ao]|banqueta|taburete|piso|escritorio|locker|casillero|perchero|velador|planta|arbol|arbusto|palmera|macet(?:a|ero)|jardinera)(?:e?s)?\b/;
/** "Mesa de trabajo" es un mesón, aunque empiece igual que la del comedor. */
const WORKTOP =
  /\b(?:trabajo|apoyo|preparacion|inox\w*|acero|fri[ao]|caliente|refrigerad[ao]|lavado|armado|entrada|salida|cocina)\b/;

/** ¿Es nombre de mueble o de planta? Lo que no se conoce es un equipo: así nada sale callado de la cotización. */
export function isFurnitureName(label: string): boolean {
  const words = plain(label);
  return FURNITURE.test(words) && !WORKTOP.test(words);
}

/** Lo que solo parece un mueble: nadie lo ha confirmado y puede ser un equipo. */
export const isDoubtfulFurniture = (doc: Doc, id: string): boolean =>
  doc.equipment[id]?.group !== undefined && doc.facts[`${id}.label`]?.sure === "assumed";
