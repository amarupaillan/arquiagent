import type { Doc } from "./doc.ts";
import { SERVICES } from "./services/kinds.ts";

/** Medida como se dice en obra: "8 mm", "50 cm", "1,50 m". */
export function human(mm: number): string {
  const value = Math.round(Math.abs(mm) * 10) / 10;
  const text = (n: number, min: number, max: number): string => {
    const [whole = "0", decimals = ""] = n.toFixed(max).split(".");
    const kept = decimals.replace(/0+$/, "").padEnd(min, "0");
    const grouped = whole.replace(/\B(?=(\d{3})+$)/g, ".");
    return kept === "" ? grouped : `${grouped},${kept}`;
  };
  if (value < 10) return `${text(value, 0, 1)} mm`;
  if (Math.round(value) < 1000) return `${text(Math.round(value) / 10, 0, 1)} cm`;
  return `${text(value / 1000, 2, 3)} m`;
}

const ELEMENT_NAMES = {
  column: "el pilar",
  beam: "la viga",
  duct: "el ducto",
  counter: "el mesón",
  plinth: "el zócalo",
} as const;
const LEVEL_NAMES = {
  flat: "el desnivel",
  ramp: "la rampa",
  steps: "las gradas",
  fall: "el piso con caída",
} as const;
const OPENING_NAMES = { door: "la puerta", window: "la ventana", pass: "el paso" } as const;

/** El nombre lo escribe la persona; el artículo se deduce de la primera palabra. */
export function withArticle(label: string): string {
  const name = label.trim().replace(/^(el|la|los|las)\s+/i, "");
  const first = (name.split(/\s+/)[0] ?? "").toLowerCase();
  const text = name.charAt(0).toLowerCase() + name.slice(1);
  // "lavaplatos", "portarrollos": compuestos en singular, aunque terminen en s.
  if (/^(lava|porta|corta|para|guarda|saca)\w*s$/.test(first)) return `el ${text}`;
  if (/(as|iones)$/.test(first)) return `las ${text}`;
  if (/(os|ores)$/.test(first)) return `los ${text}`;
  return /(a|ión|dad)$/.test(first) ? `la ${text}` : `el ${text}`;
}

const own = <T>(record: Record<string, T>, id: string): T | undefined =>
  Object.hasOwn(record, id) ? record[id] : undefined;

/** Cómo se nombra una pieza al hablarle a la persona. Los ids no se muestran nunca. */
export function nameOf(doc: Doc, id: string): string {
  const equipment = own(doc.equipment, id);
  if (equipment) return withArticle(equipment.label);
  const element = own(doc.elements, id);
  if (element) return element.label ? withArticle(element.label) : ELEMENT_NAMES[element.type];
  const opening = own(doc.openings, id);
  if (opening) return OPENING_NAMES[opening.type];
  const space = own(doc.spaces, id);
  if (space) return `el recinto ${space.name}`;
  const service = own(doc.services ?? {}, id);
  if (service) {
    if (service.label) return withArticle(service.label);
    if (service.run) return "la canaleta";
    return service.service === "drain"
      ? "el desagüe"
      : `el punto de ${SERVICES[service.service].name}`;
  }
  const level = own(doc.floor_levels ?? {}, id);
  if (level) return level.name ? withArticle(level.name) : LEVEL_NAMES[level.shape.kind];
  if (own(doc.walls, id)) return "el muro";
  if (own(doc.soffits, id)) return "la cenefa";
  if (own(doc.ceilings, id)) return "el cielo";
  if (own(doc.dimensions, id)) return "la cota";
  if (own(doc.notes, id)) return "la nota";
  if (own(doc.underlays, id)) return "la imagen de fondo";
  return "esa pieza";
}

export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** "de la cocina", "del muro". */
export const of = (name: string): string =>
  name.startsWith("el ") ? `del ${name.slice(3)}` : `de ${name}`;

/** "a la cocina", "al muro". */
export const to = (name: string): string =>
  name.startsWith("el ") ? `al ${name.slice(3)}` : `a ${name}`;
