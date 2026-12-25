import type { Equipment, Op } from "@arquiagent/ops-schema";

import type { Doc } from "./doc.ts";
import { plain } from "./kinds.ts";

/**
 * Sillas, mesas y plantas: están en el plano, pero no se compran como equipos de la cocina. Tiene que
 * calzar el nombre entero: "Mesa redonda" es del comedor; "Mesa de prelavado", un equipo.
 */
const THING =
  "sill(?:a|on|in)|sofa|mesa|mesita|banc[ao]|banqueta|taburete|piso|escritorio|locker|casillero|perchero|velador|planta|arbol|arbusto|palmera|macet(?:a|ero)|jardinera";
const DETAIL = [
  "(?:de|del|para)(?: el| la)? (?:comedor|oficina|escritorio|reunion(?:es)?|visitas?|bar|terraza|centro|jardin|interior|camarin|vestidor)",
  "(?:de|para) \\d+(?: personas?| puestos?)?",
  "alt[ao]|redond[ao]|ovalad[ao]|plegable|apilable|comedor|oficina|con ruedas",
  "\\d+",
].join("|");
const FURNITURE = new RegExp(`^(?:${THING})(?:e?s)?(?: (?:${DETAIL})s?)*$`);

/** ¿Es nombre de mueble o de planta? Lo que no se conoce es un equipo: nada sale callado de la cotización. */
export const isFurnitureName = (label: string): boolean => FURNITURE.test(plain(label));

/** Lo que solo parece un mueble: nadie lo ha confirmado y puede ser un equipo. */
export const isDoubtfulFurniture = (doc: Doc, id: string): boolean =>
  doc.equipment[id]?.group !== undefined && doc.facts[`${id}.label`]?.sure === "assumed";

/** Lo que no va en la lista de equipos. Con nombre de equipo o de la librería se cotiza, diga lo que diga su grupo. */
export function isLeftOut(
  doc: Doc,
  { id, group, label, catalog_id, library_id }: Equipment,
): boolean {
  if (group === undefined || isDoubtfulFurniture(doc, id)) return false;
  return (catalog_id ?? library_id) === undefined && isFurnitureName(label);
}

/**
 * Lo que cambia con un nombre nuevo. Con uno de equipo, o si es un producto que se compra, deja de ser
 * mueble. Dicho qué equipo es, su nombre deja de ser una duda; con nombre de mueble la duda sigue: solo
 * confirmarlo a propósito lo saca de la cotización.
 */
export function renaming(
  doc: Doc,
  { id, group }: Equipment,
  label: string,
  product = false,
): { patch: { label: string; group?: null }; facts: Op[] } {
  const moved = group !== undefined && (product || !isFurnitureName(label));
  const key = `${id}.label`;
  const settled = doc.facts[key]?.sure === "assumed" && (group === undefined || moved);
  return {
    patch: { label, ...(moved ? { group: null } : {}) },
    facts: settled ? [{ op: "fact.set", key, fact: null }] : [],
  };
}
