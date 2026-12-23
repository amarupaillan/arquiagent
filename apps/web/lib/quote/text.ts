import type { QuoteChange } from "./changes";
import type { Group, Quote, QuoteLine } from "./lines";
import { pesos } from "./money";

export const GROUP_TITLES: Record<Group, string> = {
  buy: "Equipos a comprar",
  make: "Componentes a fabricar",
};

export const missingText = (missing: number): string =>
  missing === 1 ? "Falta 1 precio" : `Faltan ${missing} precios`;

/** Con un precio que falta, el total no es el total. */
export const totalLabel = ({ missing }: Quote): string => (missing > 0 ? "Total parcial" : "Total");

/** Lo que hay que saber de un precio antes de confiar en él. */
export function priceNote({ manual, library, unit, resized }: QuoteLine): string {
  if (library === null || (manual !== null && library.currency === "CLP")) return "";
  if (resized) return "El precio de la librería es de otra medida";
  if (library.currency !== "CLP") {
    return `En la librería: ${library.currency} ${library.amount.toLocaleString("es-CL")}`;
  }
  return unit === null ? "" : `De la librería${library.kind ? `, ${library.kind}` : ""}`;
}

/** Bajo el nombre: marca y modelo, medidas y avisos. */
export const aboutLine = (line: QuoteLine): string =>
  [line.maker, line.detail, line.assumed ? "medidas supuestas" : ""].filter(Boolean).join(" · ");

export const stayingText = (stays: "existing" | "demolish" | null): string =>
  stays === "demolish" ? "Se retira" : "Ya está en el local";

export const priceOrMissing = (amount: number | null): string =>
  amount === null ? "Sin precio" : pesos(amount);

export const CHANGE_NAMES: Record<QuoteChange["kind"], string> = {
  added: "Se agregó",
  removed: "Se quitó",
  changed: "Cambió",
  moved: "Se movió",
};
