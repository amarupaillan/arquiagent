import Link from "next/link";

import { type Goal, type GoalRow, type Group, GROUPS, type Lack } from "../../lib/library/goal";
import { AddSheets } from "./add-sheets";
import { Panel } from "../menu/parts";
import { productPath } from "./say";
import { Tags } from "./parts";

const LACKS: Record<Lack, string> = {
  permission: "Falta el permiso escrito de la marca",
  sheet: "Falta su ficha",
  account: "Pide cuenta para bajar el 3D",
  model: "Publica 3D: falta traerlo",
  format: "Tiene un archivo que la maqueta no dibuja",
  unpublished: "No se ve un 3D en su página",
  unconfirmed: "Modelo por confirmar",
};

/** Cuántos de los equipos más usados ya están en la librería. */
export function EquipmentGoal({ goal, toAdd }: { goal: Goal; toAdd: number }) {
  const { rows, total, sheets, models, lacks } = goal;
  return (
    <Panel title={`Los ${total} equipos más usados`}>
      <div className="space-y-3 px-3.5 pb-3.5">
        <dl className="grid grid-cols-3 gap-2">
          {(
            [
              ["Con ficha", sheets],
              ["Con 3D", models],
              ["Sin ficha", total - sheets],
            ] as const
          ).map(([label, count]) => (
            <div key={label} className="bg-paper-deep rounded-lg px-3 py-2">
              <dt className="text-ink-soft text-[0.8125rem]">{label}</dt>
              <dd className="text-xl font-semibold tabular-nums">{count}</dd>
            </div>
          ))}
        </dl>
        <AddSheets count={toAdd} />
        <Tags
          label="Por qué faltan"
          tags={lacks.map(({ lack, count }) => ({
            tone: "plain" as const,
            text: `${LACKS[lack]}: ${count}`,
          }))}
        />
        <div>
          {(Object.keys(GROUPS) as Group[]).map((group) => (
            <GroupRows key={group} group={group} rows={rows.filter((row) => row.group === group)} />
          ))}
        </div>
      </div>
    </Panel>
  );
}

function GroupRows({ group, rows }: { group: Group; rows: readonly GoalRow[] }) {
  if (rows.length === 0) return null;
  const done = rows.filter(({ hasSheet }) => hasSheet).length;
  return (
    <details className="border-line border-t">
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
        <span className="font-medium">{GROUPS[group]}</span>
        <span className="text-ink-soft text-[0.8125rem] tabular-nums">
          {done} de {rows.length} con ficha
        </span>
      </summary>
      <div className="overflow-x-auto pb-3">
        <table className="w-full min-w-[34rem] text-left text-[0.8125rem]">
          <thead className="text-ink-soft">
            <tr>
              {["Equipo", "Marca y modelo", "Ficha", "3D", "Qué falta"].map((title) => (
                <th key={title} scope="col" className="py-1.5 pr-3 font-medium">
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.brand} ${row.model}`} className="border-line border-t align-top">
                <td className="py-2 pr-3">{row.type}</td>
                <td className="py-2 pr-3">
                  <Model row={row} />
                </td>
                <td className="py-2 pr-3">{row.hasSheet ? "Sí" : "No"}</td>
                <td className="py-2 pr-3">{row.hasModel ? "Sí" : "No"}</td>
                <td className="py-2">{row.lack ? LACKS[row.lack] : "Nada"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

const LINK = "underline underline-offset-4";
function Model({ row: { brand, model, product, source } }: { row: GoalRow }) {
  const name = `${brand} ${model}`;
  if (product) {
    return (
      <Link href={productPath(product)} className={LINK}>
        {name}
      </Link>
    );
  }
  if (source === null) return name;
  return (
    <a href={source} target="_blank" rel="noreferrer" className={LINK}>
      {name}
    </a>
  );
}
