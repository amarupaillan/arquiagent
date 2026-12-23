import type { MeasuredV2 } from "@arquiagent/scan-contract";
import type { ReactNode } from "react";

import type { AnyResult } from "../../lib/surveys/result";
import {
  capital,
  equipmentName,
  installationName,
  measureText,
  scaleText,
} from "../../lib/surveys/words";
import { Chip } from "../menu/chip";

const WITH = { laser: "láser", huincha: "huincha" } as const;
const NAMES = { puerta: "Puerta", ventana: "Ventana", paso: "Paso" } as const;

/** Todas las medidas de una pieza. Lo que nadie comprobó va con ≈, y con su error si se sabe. */
export function Measures({ result }: { result: AnyResult }) {
  return (
    <div className="pb-2">
      {result.escala ? (
        <p className="border-line/70 border-t px-3.5 py-2 break-words">
          {scaleText(result.escala)}
        </p>
      ) : null}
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
          {vano.tipo === "ventana" || vano.antepecho.estimada ? (
            <Row name="Antepecho" value={vano.antepecho} />
          ) : null}
        </Group>
      ))}
      {result.diagonales.length > 0 ? (
        <Group title="Diagonales">
          {result.diagonales.map((line, index) => (
            <Row key={index} name={`Esquina ${line.a + 1} a ${line.b + 1}`} value={line} />
          ))}
        </Group>
      ) : null}
      {(result.equipos ?? []).map((item) => (
        <Group key={item.id} title={capital(equipmentName(item))} doubt={!item.confirmado}>
          <Row name="Ancho" value={item.ancho} />
          <Row name="Fondo" value={item.fondo} />
          <Row name="Alto" value={item.alto} />
          <Row name="Del piso a su base" value={item.base} />
        </Group>
      ))}
      {(result.instalaciones ?? []).map((item) => (
        <Group key={item.id} title={installationName(item)} doubt={!item.confirmado}>
          <Row name="Altura" value={item.altura} />
        </Group>
      ))}
    </div>
  );
}

function Group({
  title,
  doubt = false,
  children,
}: {
  title: string;
  /** Lo reconoció la IA y nadie ha dicho que sí. */
  doubt?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="border-line/70 border-t px-3.5 py-2">
      <div className="flex items-center justify-between gap-3 pb-0.5">
        <h3 className="text-ink-soft min-w-0 text-xs font-medium break-words">{title}</h3>
        {doubt ? <Chip tone="doubt">Sin confirmar</Chip> : null}
      </div>
      <dl>{children}</dl>
    </section>
  );
}

function Row({ name, value }: { name: string; value: MeasuredV2 | null }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-0.5">
      <dt>{name}</dt>
      <dd className={`text-right tabular-nums ${value?.con ? "" : "text-doubt"}`}>
        {measureText(value)}
        {value?.con ? <span className="text-ink-soft"> · {WITH[value.con]}</span> : null}
      </dd>
    </div>
  );
}
