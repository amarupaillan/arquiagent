import { bold, BOLD_MONEY, type Cell, MONEY, type Sheet, workbook, WRAP } from "../plans/workbook";
import type { QuoteChange } from "./changes";
import type { Quote } from "./lines";
import { IVA } from "./money";
import {
  aboutLine,
  CHANGE_NAMES,
  GROUP_TITLES,
  missingText,
  priceNote,
  stayingText,
  totalLabel,
} from "./text";

export interface QuoteFile {
  company: string;
  name: string;
  version: number;
  date: string;
  quote: Quote;
  changes: readonly QuoteChange[];
  /** Versión con que se compara. null: no hay hoja de cambios. */
  against: number | null;
}

/** La cotización en Excel, con fórmulas: cambiar un precio ahí recalcula los totales. */
export function quoteWorkbook(file: QuoteFile): Uint8Array<ArrayBuffer> {
  const sheets: Sheet[] = [
    { name: "Cotización", widths: [10, 34, 26, 40, 16, 16, 30], rows: quoteRows(file) },
  ];
  if (file.against !== null) {
    sheets.push({ name: "Cambios", widths: [14, 34, 60, 18], rows: changeRows(file) });
  }
  return workbook(sheets);
}

function quoteRows({ company, name, version, date, quote }: QuoteFile): Cell[][] {
  const rows: Cell[][] = [
    [bold(company)],
    [bold(`Cotización · ${name}`)],
    [{ text: `Versión ${version} del plano · ${date} · Borrador` }],
    [{ text: "Precios netos en pesos chilenos." }],
  ];
  const subtotals: string[] = [];
  for (const { group, lines, subtotal } of quote.groups) {
    if (lines.length === 0) continue;
    rows.push([], [bold(GROUP_TITLES[group])]);
    rows.push(
      ["Cantidad", "Equipo", "Marca y modelo", "Detalle", "Precio unitario", "Total", "Nota"].map(
        bold,
      ),
    );
    const first = rows.length + 1;
    for (const line of lines) {
      const row = rows.length + 1;
      rows.push([
        { value: line.quantity },
        { text: line.name, style: WRAP },
        { text: line.maker, style: WRAP },
        { text: aboutLine({ ...line, maker: "" }), style: WRAP },
        line.unit === null ? null : { value: line.unit, style: MONEY },
        { formula: `IF(E${row}="","",A${row}*E${row})`, value: line.total, style: MONEY },
        { text: line.unit === null ? "Sin precio" : priceNote(line), style: WRAP },
      ]);
    }
    const last = rows.length;
    subtotals.push(`F${last + 1}`);
    rows.push([
      ...EMPTY_4,
      bold("Subtotal"),
      { formula: `SUM(F${first}:F${last})`, value: subtotal, style: BOLD_MONEY },
    ]);
  }
  rows.push([]);
  const net = rows.length + 1;
  rows.push(
    [
      ...EMPTY_4,
      bold("Neto"),
      { formula: subtotals.join("+") || "0", value: quote.net, style: BOLD_MONEY },
    ],
    [
      ...EMPTY_4,
      { text: `IVA ${IVA * 100}%` },
      { formula: `ROUND(F${net}*${IVA},0)`, value: quote.iva, style: MONEY },
    ],
    [
      ...EMPTY_4,
      bold(totalLabel(quote)),
      { formula: `F${net}+F${net + 1}`, value: quote.total, style: BOLD_MONEY },
      quote.missing > 0 ? { text: missingText(quote.missing) } : null,
    ],
  );
  if (quote.staying.length > 0) {
    rows.push([], [bold("No se cotiza")]);
    for (const { name: piece, detail, stays } of quote.staying) {
      rows.push([null, { text: piece }, { text: stayingText(stays) }, { text: detail }]);
    }
  }
  return rows;
}

const EMPTY_4: Cell[] = [null, null, null, null];

function changeRows({ version, against, changes }: QuoteFile): Cell[][] {
  return [
    [bold(`De la versión ${against} a la versión ${version}, con los precios de hoy`)],
    [],
    ["Cambio", "Equipo", "Detalle", "Diferencia neta"].map(bold),
    ...(changes.length === 0 ? [[{ text: "Sin cambios en los equipos" }]] : []),
    ...changes.map((item): Cell[] => [
      { text: CHANGE_NAMES[item.kind] },
      { text: item.name, style: WRAP },
      { text: item.detail, style: WRAP },
      item.delta === null ? { text: "Falta un precio" } : { value: item.delta, style: MONEY },
    ]),
  ];
}
