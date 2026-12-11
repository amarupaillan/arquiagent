"use client";

import Image from "next/image";
import { useState } from "react";

import type { PlanMessage } from "../../lib/plans/state";
import type { CheckedMeasurement } from "../../lib/sketch/read";
import { Button } from "../ui/button";
import { FoldIcon } from "./icons";
import { metres } from "./plan-view";

const SUMMARY =
  "text-ink-soft -ml-1 flex min-h-11 cursor-pointer list-none items-center gap-1 font-medium [&::-webkit-details-marker]:hidden";

interface MessageProps {
  planId: string;
  message: PlanMessage;
  /** Solo el último mensaje se puede responder. */
  last: boolean;
  canDraw: boolean;
  learned: readonly string[];
  onAnswer: (text: string) => void;
  onRemember: (text: string) => Promise<string | null>;
}

export function Message({
  planId,
  message,
  last,
  canDraw,
  learned,
  onAnswer,
  onRemember,
}: MessageProps) {
  return (
    <li className="space-y-3">
      <Said
        text={message.said}
        photo={message.hasPhoto ? `/api/planos/${planId}/foto/${message.id}` : null}
      />
      {message.reply ? (
        <Reply
          reply={message.reply}
          last={last}
          canDraw={canDraw}
          learned={learned}
          onAnswer={onAnswer}
          onRemember={onRemember}
        />
      ) : null}
    </li>
  );
}

/** Lo que dijo el arquitecto. */
export function Said({ text, photo }: { text: string; photo: string | null }) {
  return (
    <div className="bg-sheet border-line ml-8 w-fit max-w-full justify-self-end rounded-2xl rounded-br-sm border p-3">
      {photo ? (
        <Image
          src={photo}
          alt="Foto del croquis que mandó"
          unoptimized
          width={320}
          height={240}
          className="mb-2 h-auto max-h-44 w-auto max-w-full rounded-md object-contain last:mb-0"
        />
      ) : null}
      {text ? <p className="break-words whitespace-pre-wrap">{text}</p> : null}
    </div>
  );
}

function Reply({
  reply,
  last,
  canDraw,
  learned,
  onAnswer,
  onRemember,
}: {
  reply: NonNullable<PlanMessage["reply"]>;
} & Omit<MessageProps, "planId" | "message">) {
  const { details, outcome } = reply;
  const undone = outcome === "undone";
  return (
    <div className="space-y-3">
      <p className={undone ? "text-ink-soft line-through" : "whitespace-pre-wrap"}>
        {reply.understood}
      </p>
      {undone ? (
        <p className="text-ink-soft text-base">Lo deshizo. El plano quedó como antes.</p>
      ) : null}

      {!undone && details.warnings.length > 0 ? (
        <div className="bg-doubt-soft text-doubt rounded-lg p-3">
          <p className="font-semibold">Revise esto</p>
          <ul className="mt-1 space-y-1">
            {details.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {details.questions.length > 0 && !undone ? (
        <Questions questions={details.questions} active={last && canDraw} onAnswer={onAnswer} />
      ) : null}

      {details.assumptions.length > 0 && !undone ? (
        <details open={last} className="group text-base">
          <summary className={SUMMARY}>
            <FoldIcon />
            Lo que supuse
          </summary>
          <ul className="list-disc space-y-1 pl-5">
            {details.assumptions.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </details>
      ) : null}

      {details.measurements.length > 0 && !undone ? (
        <Measurements items={details.measurements} />
      ) : null}

      {last && canDraw && !undone
        ? details.lessons.map((lesson) => (
            <Lesson
              key={lesson}
              text={lesson}
              saved={learned.includes(lesson)}
              onRemember={onRemember}
            />
          ))
        : null}
    </div>
  );
}

function Questions({
  questions,
  active,
  onAnswer,
}: {
  questions: NonNullable<PlanMessage["reply"]>["details"]["questions"];
  active: boolean;
  onAnswer: (text: string) => void;
}) {
  const [picked, setPicked] = useState<Record<number, string>>({});
  const several = questions.length > 1;
  const answer = (choices: Record<number, string>): void => {
    onAnswer(
      questions
        .flatMap((question, index) => {
          const choice = choices[index];
          return choice ? [`${question.text} ${choice}.`] : [];
        })
        .join("\n"),
    );
  };
  return (
    <div className="space-y-3">
      {questions.map((question, index) => (
        <fieldset key={question.text} className="border-ink bg-sheet rounded-lg border-2 p-3">
          <legend className="sr-only">Pregunta</legend>
          <p className="font-semibold">{question.text}</p>
          {active && question.options.length > 0 ? (
            <div className="mt-3 flex flex-col gap-2">
              {question.options.map((option) => {
                const chosen = picked[index] === option;
                return (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={several ? chosen : undefined}
                    onClick={() => {
                      if (!several) return answer({ [index]: option });
                      setPicked((before) => ({ ...before, [index]: option }));
                    }}
                    className={`min-h-12 rounded-md border px-4 py-2 text-left font-medium ${
                      chosen
                        ? "border-ink bg-ink text-white"
                        : "border-input hover:bg-accent bg-sheet"
                    }`}
                  >
                    {option}
                  </button>
                );
              })}
            </div>
          ) : null}
        </fieldset>
      ))}
      {active && several ? (
        <Button
          type="button"
          size="lg"
          className="w-full"
          disabled={Object.keys(picked).length === 0}
          onClick={() => answer(picked)}
        >
          Enviar respuestas
        </Button>
      ) : null}
      {active ? (
        <p className="text-ink-soft text-base">Si no es ninguna, escríbalo abajo.</p>
      ) : null}
    </div>
  );
}

function Measurements({ items }: { items: readonly CheckedMeasurement[] }) {
  const good = items.filter((item) => item.check.status === "ok").length;
  const summary =
    good === items.length
      ? items.length === 1
        ? "La medida calza con el plano"
        : `Las ${items.length} medidas calzan con el plano`
      : `${good} de ${items.length} medidas calzan con el plano`;
  return (
    <details className="group text-base">
      <summary className={SUMMARY}>
        <FoldIcon />
        {summary}
      </summary>
      <ul className="divide-line divide-y">
        {items.map((item, index) => (
          <li key={index} className="flex gap-3 py-2">
            <span className="font-plan w-20 shrink-0 text-lg leading-6">{item.text}</span>
            <span className="min-w-0">
              {item.what}
              <MeasurementState item={item} />
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function MeasurementState({ item }: { item: CheckedMeasurement }) {
  if (item.mm === null) return <span className="text-doubt block">No la pude leer</span>;
  if (item.check.status === "mismatch") {
    return (
      <span className="text-redline block">
        No calza: en el plano da {metres(item.check.actual)} m
      </span>
    );
  }
  if (!item.sure) return <span className="text-doubt block">Revise la letra</span>;
  return null;
}

function Lesson({
  text,
  saved,
  onRemember,
}: {
  text: string;
  saved: boolean;
  onRemember: (text: string) => Promise<string | null>;
}) {
  const [state, setState] = useState<"idle" | "saving" | "saved" | "hidden">(
    saved ? "saved" : "idle",
  );
  const [error, setError] = useState<string | null>(null);
  if (state === "hidden") return null;
  return (
    <div className="border-line rounded-lg border p-3">
      <p className="text-ink-soft text-base">
        {state === "saved"
          ? "Guardado para sus próximos croquis:"
          : "¿Lo recuerdo para la próxima?"}
      </p>
      <p className="font-medium">{text}</p>
      {state === "saved" ? null : (
        <div className="mt-3 flex gap-2">
          <Button
            type="button"
            size="touch"
            disabled={state === "saving"}
            onClick={async () => {
              setState("saving");
              const failure = await onRemember(text);
              setError(failure);
              setState(failure === null ? "saved" : "idle");
            }}
          >
            Sí, recuérdelo
          </Button>
          <Button type="button" size="touch" variant="outline" onClick={() => setState("hidden")}>
            No
          </Button>
        </div>
      )}
      {error ? (
        <p role="alert" className="text-redline mt-2 text-base">
          {error}
        </p>
      ) : null}
    </div>
  );
}
