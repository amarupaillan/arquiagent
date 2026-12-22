"use client";

import Image from "next/image";
import { useState } from "react";

import type { PlanMessage } from "../../lib/plans/state";
import type { CheckedMeasurement } from "../../lib/sketch/read";
import { BrandMark } from "../brand";
import { Button } from "../ui/button";
import { answersOnly } from "./answers";
import { FoldIcon } from "./icons";
import { metres } from "./plan-view";
import { type Quoted, QuoteLine } from "./quote";

const SUMMARY =
  "text-ink-soft hover:text-ink -ml-1 flex min-h-12 cursor-pointer list-none items-center gap-1 rounded-lg font-medium [&::-webkit-details-marker]:hidden";

type Questions = NonNullable<PlanMessage["reply"]>["details"]["questions"];

interface MessageProps {
  planId: string;
  message: PlanMessage;
  /** Lo que preguntó la IA justo antes: si el mensaje lo responde, se muestra solo la respuesta. */
  asked: Questions;
  /** Solo el último mensaje se puede responder. */
  last: boolean;
  canDraw: boolean;
  learned: readonly string[];
  quote: (ids: readonly string[]) => Quoted[];
  onAnswer: (text: string) => void;
  onRemember: (text: string) => Promise<string | null>;
}

export function Message({
  planId,
  message,
  asked,
  last,
  canDraw,
  learned,
  quote,
  onAnswer,
  onRemember,
}: MessageProps) {
  return (
    <li className="space-y-4">
      <Said
        text={message.said}
        photo={message.hasPhoto ? `/api/planos/${planId}/foto/${message.id}` : null}
        asked={asked}
        quotes={quote(message.about)}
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
export function Said({
  text,
  photo,
  asked,
  quotes = [],
}: {
  text: string;
  photo: string | null;
  asked: Questions;
  quotes?: readonly Quoted[];
}) {
  const answers = photo ? null : answersOnly(text, asked);
  if (answers) {
    return (
      <div className="bg-paper-deep ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md px-4 py-3">
        <p className="text-ink-soft text-sm font-medium">
          {answers.length === 1 ? "Su respuesta" : "Sus respuestas"}
        </p>
        {answers.map((answer, index) => (
          <p key={index} className="font-medium break-words">
            {answer}
          </p>
        ))}
      </div>
    );
  }
  return (
    <div className="bg-paper-deep ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md px-4 py-3">
      <QuoteLine quotes={quotes} />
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

/** Una respuesta corta, sin medidas ni preguntas. */
export const Answer = ({ text }: { text: string }) => (
  <div className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-3">
    <BrandMark className="mt-0.5 size-7" />
    <p className="min-w-0 whitespace-pre-wrap">{text}</p>
  </div>
);

function Reply({
  reply,
  last,
  canDraw,
  learned,
  onAnswer,
  onRemember,
}: {
  reply: NonNullable<PlanMessage["reply"]>;
} & Omit<MessageProps, "planId" | "message" | "asked" | "quote">) {
  const { details, outcome } = reply;
  const undone = outcome === "undone";
  // Preguntó antes de dibujar: "0 de 2 medidas calzan" sonaría a error y todavía no hay nada que calce.
  const onlyAsks = outcome === "info" && details.questions.length > 0;
  return (
    <div className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-3">
      <BrandMark className="mt-0.5 size-7" />
      <div className="min-w-0 space-y-3">
        <p className={undone ? "text-ink-soft line-through" : "whitespace-pre-wrap"}>
          {reply.understood}
        </p>
        {undone ? (
          <p className="text-ink-soft text-base">Lo deshizo. El plano quedó como antes.</p>
        ) : null}

        {!undone && details.warnings.length > 0 ? (
          <div className="bg-doubt-soft text-doubt rounded-xl p-4">
            <p className="font-semibold">Revise esto</p>
            <ul className="mt-1 space-y-1">
              {details.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {details.questions.length > 0 && !undone ? (
          <QuestionList
            questions={details.questions}
            active={last && canDraw}
            onAnswer={onAnswer}
          />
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

        {details.measurements.length > 0 && !undone && !onlyAsks ? (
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
    </div>
  );
}

function QuestionList({
  questions,
  active,
  onAnswer,
}: {
  questions: Questions;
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
        <fieldset
          key={question.text}
          className="border-ink bg-sheet shadow-card rounded-xl border border-l-4 p-4"
        >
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
                    className={`flex min-h-12 items-center gap-3 rounded-lg border px-4 py-2 text-left font-medium ${
                      chosen
                        ? "border-ink bg-ink text-white"
                        : "border-input hover:bg-paper-deep bg-sheet"
                    }`}
                  >
                    {several ? (
                      <span
                        aria-hidden="true"
                        className={`flex size-5 shrink-0 items-center justify-center rounded-full border-2 ${
                          chosen ? "border-white" : "border-line-strong"
                        }`}
                      >
                        {chosen ? <span className="size-2.5 rounded-full bg-white" /> : null}
                      </span>
                    ) : null}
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
          title={Object.keys(picked).length === 0 ? "Elija al menos una opción" : undefined}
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
    <div className="border-line bg-paper rounded-xl border p-4">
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
          <Button type="button" variant="outline" onClick={() => setState("hidden")}>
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
