import { sourcesOf } from "../../lib/services/export";
import {
  type Cell,
  type ServiceRow,
  SERVICES,
  type ServiceTable as Table,
} from "../../lib/services/table";
import { cellText, NO_DATA, rowNotes } from "../../lib/services/text";
import { Panel } from "../menu/parts";

/** Una fila por equipo y una columna por servicio. En pantalla angosta se corre hacia el lado. */
export function ServicePanel({ title, rows }: { title: string; rows: readonly ServiceRow[] }) {
  return (
    <Panel title={title}>
      <div
        role="region"
        aria-label={title}
        // Con el teclado también se puede correr.
        tabIndex={0}
        className="focus-visible:outline-ring border-line/70 overflow-x-auto border-t focus-visible:outline-3 focus-visible:-outline-offset-3"
      >
        <table className="w-full min-w-[53rem] table-fixed text-left text-sm">
          <thead className="text-ink-soft">
            <tr>
              <th scope="col" className={`${FIRST} py-2 font-normal`}>
                Equipo
              </th>
              {SERVICES.map(([type, name]) => (
                <th key={type} scope="col" className="px-2.5 py-2 font-normal">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <Row key={row.key} row={row} />
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

const FIRST = "bg-sheet sticky left-0 w-48 pr-2.5 pl-3.5";

function Row({ row }: { row: ServiceRow }) {
  return (
    <tr className="border-line/70 border-t align-top">
      <th scope="row" className={`${FIRST} py-2.5 font-normal`}>
        <span className="block text-base font-medium break-words">
          {row.quantity > 1 ? `${row.quantity} × ` : ""}
          {row.name}
        </span>
        {row.maker ? <span className="block break-words">{row.maker}</span> : null}
        <span className="text-ink-soft block break-words">{row.detail}</span>
        {rowNotes(row).map((note) => (
          <span key={note} className="text-doubt block">
            {note}
          </span>
        ))}
      </th>
      {SERVICES.map(([type]) => (
        <td key={type} className="px-2.5 py-2.5 break-words">
          <CellText cell={row.cells[type]} />
        </td>
      ))}
    </tr>
  );
}

function CellText({ cell }: { cell: Cell }) {
  if (cell.state === "unknown") return <span className="text-doubt">{NO_DATA}</span>;
  if (cell.state === "none") return <span className="text-ink-soft">{cellText(cell)}</span>;
  return cell.facts.map(({ spec }) => (
    <span key={spec} className="block">
      {spec}
    </span>
  ));
}

/** De dónde sale cada dato, para revisarlo contra la ficha. */
export function SourcesPanel({ table }: { table: Table }) {
  const sources = sourcesOf(table);
  if (sources.length === 0) return null;
  return (
    <Panel title="De dónde sale cada dato">
      <ul>
        {sources.map(({ row, lines }) => (
          <li key={row.key} className="border-line/70 border-t">
            <details>
              <summary className="hover:bg-ink/5 flex min-h-11 cursor-pointer items-center px-3.5 py-2 font-medium">
                {[row.name, row.maker].filter(Boolean).join(" · ")}
              </summary>
              <div className="space-y-2.5 px-3.5 pb-3.5 text-sm">
                {row.url ? (
                  <a
                    href={row.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-11 items-center font-medium underline underline-offset-4"
                  >
                    Abrir la ficha
                  </a>
                ) : null}
                {lines.map(({ service, text, source }, i) => (
                  <p key={i} className="break-words">
                    <span className="font-medium">{service}:</span> {text}
                    {source ? <span className="text-ink-soft block">{source}</span> : null}
                  </p>
                ))}
              </div>
            </details>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
