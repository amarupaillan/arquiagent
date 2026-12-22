"use client";

import { useEffect, useRef } from "react";

import type { JobView } from "../../lib/plans/jobs";
import type { PlanMessage } from "../../lib/plans/state";
import { Button } from "../ui/button";
import { Composer } from "./composer";
import { Message, Said } from "./conversation";
import type { PreparedPhoto } from "./photo";

export interface Draft {
  said: string;
  photo: string | null;
  /** El servidor ya la recibió: el próximo mensaje que llegue es este. */
  sent?: boolean;
}

interface ChatPanelProps {
  planId: string;
  messages: readonly PlanMessage[];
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
  onSend: (said: string, photo: PreparedPhoto | null) => Promise<boolean>;
  onRetry: () => void;
  onRemember: (text: string) => Promise<string | null>;
}

/** Lo conversado sobre el plano y la caja para escribir. */
export function ChatPanel(props: ChatPanelProps) {
  const { messages, draft, working, failure, canDraw, busy } = props;
  const end = useRef<HTMLDivElement>(null);
  const last = messages.at(-1);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [last?.id, draft, last?.reply, failure]);

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-5">
        <ol className="space-y-7">
          {messages.map((message, index) => (
            <Message
              key={message.id}
              planId={props.planId}
              message={message}
              asked={messages[index - 1]?.reply?.details.questions ?? []}
              last={message === last && draft === null}
              canDraw={canDraw && !working && !busy}
              learned={props.learned}
              onAnswer={(text) => void props.onSend(text, null)}
              onRemember={props.onRemember}
            />
          ))}
          {draft ? (
            <li>
              <Said
                text={draft.said}
                photo={draft.photo}
                asked={last?.reply?.details.questions ?? []}
              />
            </li>
          ) : null}
        </ol>
        <div aria-live="polite" className="mt-4">
          {working ? <Progress job={props.job} first={props.first} /> : null}
          {failure && canDraw ? (
            <div className="bg-redline-soft rounded-xl p-4">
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
        <p role="alert" className="bg-redline-soft text-redline px-5 py-3 text-base">
          {props.problem}
        </p>
      ) : null}
      {canDraw ? (
        <Composer
          disabled={working || busy}
          focus={props.focus}
          unsent={props.unsent}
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
      className={`text-pencil font-medium ${said === undefined ? "bg-pencil-soft rounded-xl px-4 py-3" : ""}`}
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
