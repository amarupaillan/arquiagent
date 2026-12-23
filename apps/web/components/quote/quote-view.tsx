import type { QuoteChange } from "../../lib/quote/changes";
import type { Group, QuoteGroup, QuoteLine } from "../../lib/quote/lines";
import { change, pesos } from "../../lib/quote/money";
import type { QuoteView } from "../../lib/quote/store";
import {
  aboutLine,
  CHANGE_NAMES,
  GROUP_TITLES,
  missingText,
  priceNote,
  priceOrMissing,
  stayingText,
  totalLabel,
} from "../../lib/quote/text";
import { Panel } from "../menu/parts";
import { GroupButton } from "./group-button";
import { PriceField } from "./price-field";

/** Cantidad, pieza, precio y total. En el teléfono la pieza ocupa todo el ancho. */
const GRID =
  "grid grid-cols-[2rem_minmax(0,1fr)_minmax(0,1fr)] gap-x-3 sm:grid-cols-[2rem_minmax(0,1fr)_9rem_7.5rem]";

export interface QuoteActions {
  price: (key: string, text: string) => Promise<string | null>;
  group: (key: string, group: Group) => Promise<string | null>;
}

export function Totals({ view: { quote, before } }: { view: QuoteView }) {
  // Con precios que faltan en un lado, la diferencia sería entre dos cuentas incompletas.
  const complete = before !== null && before.missing === 0 && quote.missing === 0;
  return (
    <section
      aria-label="Total"
      className="bg-sheet shadow-card flex flex-wrap items-end gap-x-8 gap-y-3 rounded-xl p-4"
    >
      <div className="min-w-0 flex-1 basis-48">
        <p className="text-ink-soft text-[0.8125rem]">{totalLabel(quote)} con IVA</p>
        <p className="text-[1.75rem] leading-tight font-semibold tracking-tight">
          {pesos(quote.total)}
        </p>
        {quote.missing > 0 ? (
          <p className="text-doubt mt-1">
            {missingText(quote.missing)}. El total no {quote.missing === 1 ? "lo" : "los"} incluye.
          </p>
        ) : null}
        {complete && quote.net !== before.net ? (
          <p className="text-ink-soft mt-1">
            {change(quote.net - before.net)} neto respecto de la versión comparada
          </p>
        ) : null}
      </div>
      <dl className="grid grid-cols-[auto_auto] gap-x-6 gap-y-0.5 text-right">
        <dt className="text-ink-soft">Neto</dt>
        <dd>{pesos(quote.net)}</dd>
        <dt className="text-ink-soft">IVA 19%</dt>
        <dd>{pesos(quote.iva)}</dd>
      </dl>
    </section>
  );
}

export function GroupPanel({
  group: { group, lines, subtotal, missing },
  actions,
}: {
  group: QuoteGroup;
  /** null: solo se puede mirar. */
  actions: QuoteActions | null;
}) {
  return (
    <Panel title={GROUP_TITLES[group]}>
      {lines.length === 0 ? (
        <p className="text-ink-soft border-line/70 border-t px-3.5 py-3">
          {group === "buy" ? "Nada que comprar en este plano." : "Nada que fabricar en este plano."}
        </p>
      ) : (
        <>
          <div
            aria-hidden="true"
            className={`${GRID} text-ink-soft px-3.5 pb-1.5 text-[0.8125rem] max-sm:hidden`}
          >
            <span>Cant.</span>
            <span>Detalle</span>
            <span className="text-right">Unitario neto</span>
            <span className="text-right">Total</span>
          </div>
          <ul>
            {lines.map((line) => (
              <LineRow key={line.key} line={line} actions={actions} />
            ))}
          </ul>
          <p className="border-line/70 flex flex-wrap justify-end gap-x-4 border-t px-3.5 py-3">
            {missing > 0 ? (
              <span className="text-doubt mr-auto">{missingText(missing)}</span>
            ) : null}
            <span className="font-semibold">Subtotal {pesos(subtotal)}</span>
          </p>
        </>
      )}
    </Panel>
  );
}

function LineRow({ line, actions }: { line: QuoteLine; actions: QuoteActions | null }) {
  const other: Group = line.group === "buy" ? "make" : "buy";
  const verb = other === "make" ? "Pasar a fabricar" : "Pasar a comprar";
  const note = priceNote(line);
  const library =
    line.library?.currency === "CLP" && !line.resized ? pesos(line.library.amount) : "Sin precio";
  return (
    <li className={`${GRID} border-line/70 items-start border-t px-3.5 py-2.5`}>
      <span className="pt-2.5 font-semibold">
        {line.quantity}
        <span className="sr-only"> unidades</span>
      </span>
      <div className="min-w-0 pt-2.5 max-sm:col-span-2">
        <p className="font-medium break-words">{line.name}</p>
        <p className="text-ink-soft text-[0.8125rem] break-words">{aboutLine(line)}</p>
        {actions ? (
          <GroupButton
            label={`${verb}: ${line.name}`}
            move={actions.group.bind(null, line.key, other)}
          >
            {verb}
          </GroupButton>
        ) : null}
      </div>
      <div className="min-w-0 max-sm:col-start-2">
        {actions ? (
          <PriceField
            // Un precio nuevo en la base rehace el campo: lo escrito antes ya no vale.
            key={line.manual}
            label={`Precio neto de ${line.name}, ${line.detail}`}
            saved={line.manual === null ? "" : pesos(line.manual)}
            placeholder={library}
            save={actions.price.bind(null, line.key)}
          />
        ) : (
          <p className="pt-2.5 text-right">{priceOrMissing(line.unit)}</p>
        )}
        {note ? <p className="text-ink-soft mt-1 text-right text-[0.8125rem]">{note}</p> : null}
      </div>
      <p className={`pt-2.5 text-right ${line.total === null ? "text-doubt" : "font-medium"}`}>
        {priceOrMissing(line.total)}
      </p>
    </li>
  );
}

export function ChangesPanel({ view: { against, changes } }: { view: QuoteView }) {
  if (against === null) return null;
  return (
    <Panel title={`Qué cambió desde la versión ${against.seq}`}>
      {changes.length === 0 ? (
        <p className="text-ink-soft border-line/70 border-t px-3.5 py-3">
          Los equipos son los mismos: la cotización no cambia.
        </p>
      ) : (
        <ul>
          {changes.map((item) => (
            <ChangeRow key={item.id} item={item} />
          ))}
        </ul>
      )}
    </Panel>
  );
}

function ChangeRow({ item }: { item: QuoteChange }) {
  return (
    <li className="border-line/70 flex flex-wrap items-baseline gap-x-3 border-t px-3.5 py-2.5">
      <span className="min-w-0 flex-1 basis-52">
        <span className="font-medium">
          {CHANGE_NAMES[item.kind]}: {item.name}
        </span>
        <span className="text-ink-soft block text-[0.8125rem] break-words">{item.detail}</span>
      </span>
      {item.kind === "moved" ? null : (
        <span className={item.delta === null ? "text-doubt" : ""}>
          {item.delta === null ? "Falta un precio" : change(item.delta)}
        </span>
      )}
    </li>
  );
}

export function StayingPanel({ view: { quote } }: { view: QuoteView }) {
  if (quote.staying.length === 0) return null;
  return (
    <Panel title="No se cotiza">
      <ul>
        {quote.staying.map((item) => (
          <li key={item.id} className="border-line/70 border-t px-3.5 py-2.5">
            {item.name}
            <span className="text-ink-soft block text-[0.8125rem]">
              {stayingText(item.stays)} · {item.detail}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
