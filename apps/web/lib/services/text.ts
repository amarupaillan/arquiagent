import type { Cell, Fact, PowerSum, ServiceRow } from "./table";

export const NO_DATA = "Sin dato";

/** Lo que va en una casilla. */
export const cellText = (cell: Cell): string =>
  cell.state === "unknown"
    ? NO_DATA
    : cell.state === "none"
      ? "No lleva"
      : cell.facts.map(({ spec }) => spec).join(" · ");

/** Lo que hay que saber de una fila antes de confiar en ella. */
export function rowNotes({ sheet, unconfirmed, resized, burner }: ServiceRow): string[] {
  return [
    ...(sheet === "none" ? ["Sin ficha: elija el equipo en la librería"] : []),
    ...(sheet === "made" ? ["Se fabrica: sus conexiones las define el proyecto"] : []),
    ...(sheet === "empty" ? ["Su ficha no trae conexiones"] : []),
    ...(unconfirmed ? ["Ficha por confirmar"] : []),
    ...(burner ? ["La ficha no dice si la potencia es eléctrica o del gas"] : []),
    ...(resized ? ["En el plano no mide lo que dice la ficha"] : []),
  ];
}

export const sourceText = ({ source }: Fact): string => source ?? "Sin fuente: por confirmar";

const units = (count: number): string => (count === 1 ? "1 equipo" : `${count} equipos`);
const kilowatts = (watts: number): string =>
  `${(watts / 1000).toLocaleString("es-CL", { maximumFractionDigits: 2 })} kW`;

export function powerText({ watts, counted, missing }: PowerSum): string {
  const known =
    counted === 0
      ? "Ningún equipo tiene una potencia eléctrica que se pueda sumar"
      : `Potencia eléctrica conocida: ${kilowatts(watts)}, de ${units(counted)}`;
  return missing === 0 ? `${known}.` : `${known}. Falta la de ${units(missing)}.`;
}

/** Va siempre: en la pantalla y en los dos archivos. */
export const LIMITS_TEXT =
  "Sale de las fichas de la librería. No es un cálculo: el diámetro, el empalme y el caudal los define el proyectista.";
export const EXISTING_TITLE = "Ya está en el local";
