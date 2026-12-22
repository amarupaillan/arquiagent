import type { ReactNode } from "react";

import type { Measured, SurveyResult } from "../../lib/surveys/result";
import { metres } from "../plan/format";

const WITH = { laser: "láser", huincha: "huincha" } as const;
const NAMES = { puerta: "Puerta", ventana: "Ventana", paso: "Paso" } as const;

/** Todas las medidas de una pieza. Lo que nadie comprobó va con ≈. */
export function Measures({ result }: { result: SurveyResult }) {
  return (
    <div className="pb-2">
      <Group title="Muros">
        {result.muros.map((wall, index) => (
          <Row key={index} name={`Muro ${index + 1}`} value={wall} />
        ))}
      </Group>
      <Group title="Altura y espesor">
        <Row name="Altura del cielo" value={result.altura} />
        <Row name="Espesor de los muros" value={result.espesor} />
      </Group>
      {result.vanos.map((vano, index) => (
        <Group key={index} title={`${NAMES[vano.tipo]} del muro ${vano.muro + 1}`}>
          <Row name="Desde la esquina" value={vano.desde} />
          <Row name="Ancho" value={vano.ancho} />
          <Row name="Alto" value={vano.alto} />
          {vano.tipo === "ventana" ? <Row name="Antepecho" value={vano.antepecho} /> : null}
        </Group>
      ))}
      {result.diagonales.length > 0 ? (
        <Group title="Diagonales">
          {result.diagonales.map((line, index) => (
            <Row key={index} name={`Esquina ${line.a + 1} a ${line.b + 1}`} value={line} />
          ))}
        </Group>
      ) : null}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-line/70 border-t px-3.5 py-2">
      <h3 className="text-ink-soft pb-0.5 text-xs font-medium">{title}</h3>
      <dl>{children}</dl>
    </section>
  );
}

function Row({ name, value }: { name: string; value: Measured | null }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-0.5">
      <dt>{name}</dt>
      <dd className={`text-right tabular-nums ${value?.con ? "" : "text-doubt"}`}>
        {value ? `${value.con ? "" : "≈ "}${metres(value.mm)} m` : "Sin medir"}
        {value?.con ? <span className="text-ink-soft"> · {WITH[value.con]}</span> : null}
      </dd>
    </div>
  );
}
