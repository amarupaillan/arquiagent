import { plain } from "./kinds.ts";

/**
 * Marcas de equipos de cocina que se reconocen en un nombre. No están las que además son una palabra
 * corriente ("Metro", "Imperial", "Roaster"): con ellas un mesón de 1 metro parecería de marca.
 */
const BRANDS = [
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

/** La marca que nombra un texto, o null: "Horno Rational 6 bandejas" → "Rational". */
export function brandIn(text: string): string | null {
  const said = ` ${plain(text)} `;
  return PLAIN.find(([brand]) => said.includes(brand))?.[1] ?? null;
}
