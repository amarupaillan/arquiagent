import { IVA, pesos } from "./money";
import {
  aboutLine,
  GROUP_TITLES,
  missingText,
  priceNote,
  priceOrMissing,
  stayingText,
  totalLabel,
} from "./text";
import type { QuoteFile } from "./xlsx";

/** Entrada del exportador de Python (`cad_worker.quote_sheet`): todo viene escrito, allá solo se dibuja. */
export function quotePayload({ company, name, version, date, quote }: QuoteFile): string {
  return JSON.stringify({
    title: { company, name, about: `Versión ${version} del plano · ${date} · Borrador` },
    groups: quote.groups
      .filter(({ lines }) => lines.length > 0)
      .map(({ group, lines, subtotal }) => ({
        title: GROUP_TITLES[group],
        subtotal: pesos(subtotal),
        rows: lines.map((line) => ({
          quantity: String(line.quantity),
          name: line.name,
          about: [aboutLine(line), priceNote(line)].filter(Boolean).join(" · "),
          unit: priceOrMissing(line.unit),
          total: line.total === null ? "" : pesos(line.total),
        })),
      })),
    totals: [
      ["Neto", pesos(quote.net)],
      [`IVA ${IVA * 100}%`, pesos(quote.iva)],
      [totalLabel(quote), pesos(quote.total)],
    ],
    notes: [
      ...(quote.missing > 0 ? [`${missingText(quote.missing)}: el total no los incluye.`] : []),
      "Precios netos en pesos chilenos.",
      ...quote.staying.map(
        ({ name: piece, detail, stays }) =>
          `No se cotiza: ${piece} (${detail}). ${stayingText(stays)}.`,
      ),
    ],
  });
}
