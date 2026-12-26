import { bold, type Cell as SheetCell, workbook, WRAP } from "../plans/workbook";
import { type ServiceRow, SERVICES, type ServiceTable } from "./table";
import { cellText, EXISTING_TITLE, LIMITS_TEXT, powerText, rowNotes, sourceText } from "./text";

export interface ServicesFile {
  company: string;
  name: string;
  version: number;
  date: string;
  table: ServiceTable;
}

const aboutFile = ({ version, date }: ServicesFile): string =>
  `Versión ${version} del plano · ${date} · Borrador`;
const about = (row: ServiceRow): string => [row.maker, row.detail].filter(Boolean).join(" · ");
const wrap = (text: string): SheetCell => ({ text, style: WRAP });

/** El cuadro en Excel. La segunda hoja dice de dónde sale cada dato. */
export function servicesWorkbook(file: ServicesFile): Uint8Array<ArrayBuffer> {
  const { company, name, table } = file;
  const titles = ["Cantidad", "Equipo", "Marca y modelo", "Detalle"];
  const lineOf = (row: ServiceRow): SheetCell[] => [
    { value: row.quantity, style: WRAP },
    wrap(row.name),
    wrap(row.maker),
    wrap(row.detail),
    ...SERVICES.map(([type]) => wrap(cellText(row.cells[type]))),
    wrap(rowNotes(row).join(". ")),
  ];
  const head = [...titles, ...SERVICES.map(([, title]) => title), "Avisos"].map(bold);
  const rows: SheetCell[][] = [
    [bold(company)],
    [bold(`Cuadro de instalaciones · ${name}`)],
    [{ text: aboutFile(file) }],
    [{ text: LIMITS_TEXT }],
    [],
    head,
    ...table.rows.map(lineOf),
    [],
    [{ text: powerText(table.power) }],
    ...(table.existing.length > 0
      ? [[], [bold(EXISTING_TITLE)], head, ...table.existing.map(lineOf)]
      : []),
  ];
  const sources: SheetCell[][] = [
    ["Equipo", "Marca y modelo", "Servicio", "Dato", "De dónde sale", "Ficha"].map(bold),
    ...sourcesOf(table).flatMap(({ row, lines }) =>
      lines.map(({ service, text, source }) => [
        wrap(row.name),
        wrap(row.maker),
        wrap(service),
        wrap(text),
        wrap(source),
        wrap(row.url ?? ""),
      ]),
    ),
  ];
  return workbook([
    { name: "Instalaciones", widths: [10, 30, 28, 28, 30, 30, 24, 24, 24, 28, 34], rows },
    { name: "Fuentes", widths: [30, 28, 16, 40, 70, 50], rows: sources },
  ]);
}

export interface SourceLine {
  service: string;
  text: string;
  source: string;
}

/** De dónde sale cada dato del cuadro, por equipo. El mismo producto en dos medidas va una vez. */
export function sourcesOf(table: ServiceTable): Array<{ row: ServiceRow; lines: SourceLine[] }> {
  const seen = new Set<string>();
  return [...table.rows, ...table.existing].flatMap((row) => {
    const lines: SourceLine[] = [];
    for (const [type, service] of SERVICES) {
      const cell = row.cells[type];
      if (cell.state !== "needs") continue;
      for (const fact of cell.facts) {
        lines.push({ service, text: fact.spec, source: sourceText(fact) });
      }
    }
    // Lo que no lleva sale casi siempre de una misma revisión: va junto, no una línea por servicio.
    const without = new Map<string, string[]>();
    for (const [type, service] of SERVICES) {
      const cell = row.cells[type];
      if (cell.state !== "none") continue;
      for (const source of new Set(cell.facts.map(sourceText))) {
        without.set(source, [...(without.get(source) ?? []), service]);
      }
    }
    for (const [source, names] of without) {
      lines.push({ service: "No lleva", text: names.join(", "), source });
    }
    lines.push(...row.notes.map((text) => ({ service: "Aviso", text, source: "" })));
    const same = JSON.stringify([row.name, row.maker, lines]);
    if (lines.length === 0 || seen.has(same)) return [];
    seen.add(same);
    return [{ row, lines }];
  });
}

/** Entrada del exportador de Python (`cad_worker.services_sheet`): allá solo se dibuja. */
export function servicesPayload(file: ServicesFile): string {
  const { company, name, table } = file;
  const rowOf = (row: ServiceRow) => ({
    quantity: String(row.quantity),
    name: row.name,
    about: about(row),
    note: rowNotes(row).join(". "),
    cells: SERVICES.map(([type]) => ({
      text: cellText(row.cells[type]),
      known: row.cells[type].state !== "unknown",
    })),
  });
  return JSON.stringify({
    title: { company, name, about: aboutFile(file) },
    columns: SERVICES.map(([, title]) => title),
    groups: [
      { title: "Equipos nuevos", rows: table.rows.map(rowOf) },
      { title: EXISTING_TITLE, rows: table.existing.map(rowOf) },
    ].filter(({ rows }) => rows.length > 0),
    notes: [powerText(table.power), LIMITS_TEXT],
    sources: sourcesOf(table).map(({ row, lines }) => ({
      title: [row.name, row.maker].filter(Boolean).join(" · "),
      lines: lines.map(({ service, text, source }) =>
        [`${service}: ${text}`, source].filter(Boolean).join(" — "),
      ),
    })),
  });
}
