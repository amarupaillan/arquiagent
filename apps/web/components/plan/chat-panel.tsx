"use client";

import { Fragment, type ReactNode, useEffect, useRef } from "react";

import type { JobView } from "../../lib/plans/jobs";
import type { PlanMessage } from "../../lib/plans/state";
import { Button } from "../ui/button";
import { Composer } from "./composer";
import { Answer, Message, Said } from "./conversation";
import type { PreparedPhoto } from "./photo";
import type { Quoted } from "./quote";

export interface Draft {
  said: string;
  photo: string | null;
  /** Ids de las piezas de que hablaba. */
  about?: readonly string[];
  /** El servidor ya la recibió: el próximo mensaje que llegue es este. */
  sent?: boolean;
}

/** Lo que contestó la maqueta o el render. No cambia el plano, así que vive solo en esta visita. */
export interface Aside {
  id: number;
  /** Último mensaje que había. */
  after: string | null;
  said: string;
  answer: string;
  /** Si preguntó, lo que se puede contestar. */
  options?: ReadonlyArray<{ label: string }>;
}

interface ChatPanelProps {
  planId: string;
  messages: readonly PlanMessage[];
  asides: readonly Aside[];
  /** La respuesta que todavía espera que elija. Las opciones de las demás ya no se tocan. */
  open: number | null;
  onChoose: (option: number) => void;
  /** No elegir ninguna, y cómo se llama ese botón. */
  close: string;
  onDismiss: () => void;
  draft: Draft | null;
  working: boolean;
  job: JobView | null;
  /** Todavía no hay plano: se está leyendo el croquis. */
  first: boolean;
  failure: string | null;
  problem: string | null;
  canDraw: boolean;
  busy: boolean;
  focus: number;
  unsent: { text: string; count: number };
  learned: readonly string[];
  /** Lo que tiene elegido: de eso habla lo próximo que diga. */
  about: readonly Quoted[];
  onForget: (id: string) => void;
  quote: (ids: readonly string[]) => Quoted[];
  onSend: (said: string, photo: PreparedPhoto | null) => Promise<boolean>;
  onRetry: () => void;
  onRemember: (text: string) => Promise<string | null>;
  /** Lo que va en lugar de lo conversado: las propiedades, el historial o la revisión. */
  children?: ReactNode;
}

/**
 * Lo conversado sobre el plano y la caja para escribir. La caja no se va nunca: en cualquier pestaña se
 * puede pedir algo, y cambiar de una a otra no borra lo escrito.
 */
export function ChatPanel(props: ChatPanelProps) {
  const { messages, asides, draft, working, failure, canDraw, busy } = props;
  const end = useRef<HTMLDivElement>(null);
  const last = messages.at(-1);
  const instead = props.children != null;
  const choosing = {
    open: canDraw ? props.open : null,
    disabled: working || busy,
    onChoose: props.onChoose,
    close: props.close,
    onDismiss: props.onDismiss,
  };
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
    // En un panel bajo, lo que viene después de la pregunta no la puede dejar fuera de la vista.
    const box = end.current?.parentElement;
    (
      box?.querySelector("[data-asking]") ?? box?.querySelector("fieldset[data-active]")
    )?.scrollIntoView({ block: "nearest" });
  }, [last?.id, draft, last?.reply, failure, asides, instead, props.open]);

  return (
    <>
      {instead ? (
        <div className="panel-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {props.children}
        </div>
      ) : null}
      <div
        className={`panel-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 py-3 ${instead ? "hidden" : ""}`}
      >
        <ol className="space-y-5">
          {messages.map((message, index) => (
            <Fragment key={message.id}>
              <Message
                planId={props.planId}
                message={message}
                asked={messages[index - 1]?.reply?.details.questions ?? []}
                last={message === last && draft === null}
                canDraw={canDraw && !working && !busy}
                learned={props.learned}
                quote={props.quote}
                onAnswer={(text) => void props.onSend(text, null)}
                onRemember={props.onRemember}
              />
              <Asides {...choosing} items={asides.filter((item) => item.after === message.id)} />
            </Fragment>
          ))}
          <Asides
            {...choosing}
            items={asides.filter((item) => !messages.some(({ id }) => id === item.after))}
          />
          {draft ? (
            <li>
              <Said
                text={draft.said}
                photo={draft.photo}
                quotes={props.quote(draft.about ?? [])}
                asked={last?.reply?.details.questions ?? []}
              />
            </li>
          ) : null}
        </ol>
        <div aria-live="polite" className="mt-4">
          {working ? <Progress job={props.job} first={props.first} /> : null}
          {failure && canDraw ? (
            <div className="bg-redline-soft rounded-lg p-3">
              <p>{failure}</p>
              <Button type="button" className="mt-3" disabled={busy} onClick={props.onRetry}>
                Volver a intentar
              </Button>
            </div>
          ) : null}
        </div>
        <div ref={end} className="h-2" />
      </div>
      {props.problem ? (
        <p role="alert" className="bg-redline-soft text-redline px-3.5 py-2 text-base">
          {props.problem}
        </p>
      ) : null}
      {canDraw ? (
        <Composer
          disabled={working || busy}
          focus={props.focus}
          unsent={props.unsent}
          about={props.about}
          onForget={props.onForget}
          onSend={props.onSend}
        />
      ) : (
        <p className="border-line text-ink-soft border-t p-4 text-base">
          Su cuenta puede ver este plano, pero no cambiarlo.
        </p>
      )}
    </>
  );
}

export const Asides = ({
  items,
  open,
  disabled,
  onChoose,
  close,
  onDismiss,
}: {
  items: readonly Aside[];
  open: number | null;
  disabled: boolean;
  onChoose: (option: number) => void;
  close: string;
  onDismiss: () => void;
}) =>
  items.map(({ id, said, answer, options = [] }) => (
    <li key={id} className="space-y-2.5">
      <Said text={said} photo={null} asked={[]} />
      <div data-asking={id === open ? "" : undefined} className="space-y-2.5">
        <Answer text={answer} />
        {options.length === 0 ? null : id === open ? (
          <div role="group" aria-label="Pregunta" className="flex flex-wrap items-start gap-2">
            {options.map(({ label }, index) => (
              <Button
                key={`${index}-${label}`}
                type="button"
                variant="outline"
                disabled={disabled}
                className="h-auto min-h-11 px-4 py-2 text-left whitespace-normal"
                onClick={() => onChoose(index)}
              >
                {label}
              </Button>
            ))}
            <Button type="button" variant="ghost" onClick={onDismiss}>
              {close}
            </Button>
          </div>
        ) : (
          <p className="text-ink-soft">{options.map(({ label }) => label).join(" · ")}</p>
        )}
      </div>
    </li>
  ));

const workingText = (job: JobView | null, first: boolean): string =>
  job?.step === "checking"
    ? "Revisando las medidas"
    : job?.step === "repairing"
      ? "Corrigiendo lo que no calza"
      : first
        ? "Leyendo el croquis"
        : "Pensando el cambio";

export function Progress({
  job,
  first,
  said,
}: {
  job: JobView | null;
  first: boolean;
  /** En la franja va junto a lo que se dijo, en una línea: así el plano no cambia de tamaño. */
  said?: string;
}) {
  return (
    <p
      className={`text-pencil font-medium ${said === undefined ? "bg-pencil-soft rounded-lg px-3 py-2" : ""}`}
    >
      {said ? <span className="text-ink font-semibold">«{said}» </span> : null}
      {workingText(job, first)}…{" "}
      {job && job.seconds > 2 ? (
        <span className="text-ink-soft font-normal" aria-hidden="true">
          {job.seconds} segundos
        </span>
      ) : null}
      {job && job.seconds > 20 ? (
        <span className="text-ink-soft block text-base font-normal">
          Puede demorar hasta un minuto. Si sale de la app, sigo trabajando.
        </span>
      ) : null}
    </p>
  );
}
