import { plain } from "./kinds.ts";
import type { Doc } from "./doc.ts";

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
