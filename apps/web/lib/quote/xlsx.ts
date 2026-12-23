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
import { zip } from "./zip";

/** Estilos de `STYLES`, por posición. */
const PLAIN = 0;
const BOLD = 1;
const MONEY = 2;
const BOLD_MONEY = 3;
const WRAP = 4;

type Cell =
  | null
  | { text: string; style?: number }
  | { value: number; style?: number }
  /** `value`: el resultado, para quien abre el archivo sin recalcular. */
  | { formula: string; value: number | null; style?: number };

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
  const sheets: Array<{ name: string; widths: number[]; rows: Cell[][] }> = [
    { name: "Cotización", widths: [10, 34, 26, 40, 16, 16, 30], rows: quoteRows(file) },
  ];
  if (file.against !== null) {
    sheets.push({ name: "Cambios", widths: [14, 34, 60, 18], rows: changeRows(file) });
  }
  return zip([
    ["[Content_Types].xml", contentTypes(sheets.length)],
    ["_rels/.rels", rels([["officeDocument", "xl/workbook.xml"]])],
    [
      "xl/workbook.xml",
      `${XML}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${sheets
        .map(({ name }, i) => `<sheet name="${xml(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join("")}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
    ],
    [
      "xl/_rels/workbook.xml.rels",
      rels([
        ...sheets.map((_, i) => ["worksheet", `worksheets/sheet${i + 1}.xml`] as const),
        ["styles", "styles.xml"],
      ]),
    ],
    ["xl/styles.xml", STYLES],
    ...sheets.map(
      ({ widths, rows }, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(widths, rows)] as const,
    ),
  ]);
}

const bold = (text: string): Cell => ({ text, style: BOLD });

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

// ── Formato .xlsx ──────────────────────────────────────────────

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";

const STYLES = `${XML}<styleSheet xmlns="${MAIN}"><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0;-&quot;$&quot;#,##0"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf xfId="0"/><xf xfId="0" fontId="1" applyFont="1"/><xf xfId="0" numFmtId="164" applyNumberFormat="1"/><xf xfId="0" numFmtId="164" fontId="1" applyNumberFormat="1" applyFont="1"/><xf xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };

/** Lo que XML 1.0 no acepta se bota: un solo carácter de esos y Excel no abre el archivo. */
const xml = (text: string): string =>
  text
    .replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "")
    .replace(/[&<>"]/g, (char) => ESCAPES[char] ?? "");

/** Los textos van como texto, nunca como fórmula: un nombre que empieza con "=" no se ejecuta. */
function cellXml(cell: Cell, ref: string): string {
  if (cell === null) return "";
  const style = `r="${ref}" s="${cell.style ?? PLAIN}"`;
  if ("text" in cell) {
    return cell.text === ""
      ? ""
      : `<c ${style} t="inlineStr"><is><t xml:space="preserve">${xml(cell.text)}</t></is></c>`;
  }
  if ("formula" in cell) {
    const formula = `<f>${xml(cell.formula)}</f>`;
    return cell.value === null
      ? `<c ${style} t="str">${formula}<v></v></c>`
      : `<c ${style}>${formula}<v>${cell.value}</v></c>`;
  }
  return `<c ${style}><v>${cell.value}</v></c>`;
}

function sheetXml(widths: readonly number[], rows: ReadonlyArray<readonly Cell[]>): string {
  const cols = widths
    .map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`)
    .join("");
  const body = rows
    .map((cells, y) => {
      const inner = cells.map((cell, x) => cellXml(cell, `${"ABCDEFG"[x]}${y + 1}`)).join("");
      return `<row r="${y + 1}">${inner}</row>`;
    })
    .join("");
  return `${XML}<worksheet xmlns="${MAIN}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><cols>${cols}</cols><sheetData>${body}</sheetData><pageSetup paperSize="9" orientation="landscape" fitToHeight="0"/></worksheet>`;
}

const rels = (targets: ReadonlyArray<readonly [string, string]>): string =>
  `${XML}<Relationships xmlns="${PACKAGE}/relationships">${targets
    .map(
      ([type, target], i) =>
        `<Relationship Id="rId${i + 1}" Type="${REL}/${type}" Target="${target}"/>`,
    )
    .join("")}</Relationships>`;

function contentTypes(sheets: number): string {
  const type = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const parts = Array.from(
    { length: sheets },
    (_, i) =>
      `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${type}.worksheet+xml"/>`,
  ).join("");
  return `${XML}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/>${parts}</Types>`;
}
