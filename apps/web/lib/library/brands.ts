import { classifyEquipment, type EquipmentKind } from "@arquiagent/plan-core";

import { plain } from "./kinds.ts";

/**
 * Marcas de equipos de cocina que se reconocen en un nombre. No están las que además son una palabra
 * corriente ("Metro", "Imperial", "Roaster"): con ellas un mesón de 1 metro parecería de marca.
 */
export const BRANDS = [
  "Advance Tabco",
  "Alto-Shaam",
  "Ansul",
  "Bunn",
  "Cambro",
  "CaptiveAire",
  "Convotherm",
  "Coreco",
  "Delfield",
  "Distform",
  "Electrolux",
  "Fagor",
  "Frymaster",
  "Garland",
  "Greenheck",
  "Halton",
  "Hatco",
  "Hobart",
  "Hoshizaki",
  "InSinkErator",
  "Infrico",
  "Irinox",
  "Josper",
  "KitchenAid",
  "La Marzocco",
  "Manitowoc",
  "Meiko",
  "Merrychef",
  "Moduline",
  "Nuova Simonelli",
  "Pitco",
  "ProChef",
  "Rational",
  "Robot Coupe",
  "Sammic",
  "Scotsman",
  "Soler & Palau",
  "Southbend",
  "T&S Brass",
  "Traulsen",
  "True",
  "Turbo Air",
  "TurboChef",
  "Unox",
  "Vitamix",
  "Vollrath",
  "Vulcan",
  "Winterhalter",
  "Zanolli",
  "Zanussi",
] as const;
const PLAIN = BRANDS.map((name) => [` ${plain(name)} `, name] as const);

/** Lo que se manda a hacer a medida para un equipo. Campanas y carros no: esas marcas también los venden. */
const MADE: readonly EquipmentKind[] = [
  "counter",
  "wall_shelf",
  "wire_wall_shelf",
  "shelving",
  "wire_shelving",
];
const MADE_WORDS = /^(?:base|soporte|mueble|pedestal|tarima|cubierta|plataforma)s?\b/;
/** Equipos que `plan-core` no distingue, porque no tienen una forma propia. */
const MACHINES =
  /^(?:(?:el|la|los|las|un|una|\d+) )?(?:licuadora|cafetera|microondas|marmita|sarten|maquina|procesadora|cortadora|tostador|envasadora)/;

/**
 * "Mesón para horno Rational" es un mesón propio: la marca es del horno. Vale solo si lo primero se hace
 * a medida y después de "para" viene un equipo o su marca ("Base para Rational"). "Mesa para pizza True" y "Refrigerador para cocina True"
 * sí son de la marca. "Para cocina" no basta: casi siempre es el lugar, no el equipo.
 */
function ofItself(said: string): string {
  const at = said.indexOf(" para ");
  if (at < 0) return said;
  const [piece, other] = [said.slice(0, at).trim(), said.slice(at + 6).trim()];
  const isMade = MADE.includes(classifyEquipment({ label: piece })) || MADE_WORDS.test(piece);
  const kind = classifyEquipment({ label: other });
  const isBrand = PLAIN.some(([brand]) => `${other} `.startsWith(brand.trimStart()));
  const isEquipment = isBrand || MACHINES.test(other) || (kind !== "unknown" && kind !== "range");
  return isMade && isEquipment ? ` ${piece} ` : said;
}

/** De qué marca es lo que nombra un texto, o null: "Horno Rational 6 bandejas" → "Rational". */
export function brandIn(text: string): string | null {
  const said = ofItself(` ${plain(text)} `);
  return PLAIN.find(([brand]) => said.includes(brand))?.[1] ?? null;
}
