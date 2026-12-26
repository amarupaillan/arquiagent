import { zip } from "../quote/zip";

/** Estilos de `STYLES`, por posición. */
const PLAIN = 0;
const BOLD = 1;
export const MONEY = 2;
export const BOLD_MONEY = 3;
export const WRAP = 4;

export type Cell =
  | null
  | { text: string; style?: number }
  | { value: number; style?: number }
  /** `value`: el resultado, para quien abre el archivo sin recalcular. */
  | { formula: string; value: number | null; style?: number };

export const bold = (text: string): Cell => ({ text, style: BOLD });

export interface Sheet {
  name: string;
  widths: readonly number[];
  rows: ReadonlyArray<readonly Cell[]>;
}

/** Un archivo de Excel con esas hojas. */
export function workbook(sheets: readonly Sheet[]): Uint8Array<ArrayBuffer> {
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

/** Hasta 26 columnas. */
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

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
      const inner = cells.map((cell, x) => cellXml(cell, `${LETTERS[x]}${y + 1}`)).join("");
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
