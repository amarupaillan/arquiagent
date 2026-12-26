"use client";

import { useState } from "react";

import type { LooseText, Reading } from "../../../lib/imports/contract";
import { countOf, kindName, wrongDims } from "../../../lib/imports/tell";
import { Button } from "../../ui/button";
import { ask } from "../request";
import {
  codeQuestion,
  doubtGroups,
  type NameQuestion,
  nameQuestions,
  type Preview,
  totalSize,
} from "./edits";

const FEW = 8;

/** Cuánto mide, cuántas cosas hay y qué conviene mirar antes de crear el plano. */
export function ReviewList({
  reading,
  preview,
  unanswered,
  selected,
  onPick,
  onNames,
}: {
  reading: Reading;
  preview: Preview;
  /** Lo escrito sin su dibujo que nadie ha contestado: cuenta en la duda de su código. */
  unanswered: readonly LooseText[];
  selected: string | null;
  onPick: (id: string) => void;
  onNames: (names: Array<{ id: string; name: string | null }>) => void;
}) {
  const [all, setAll] = useState(false);
  const size = totalSize(preview.drawing);
  const { doubts } = preview;
  const warnings = [
    ...new Set([
      ...wrongDims(reading),
      ...reading.notes,
      ...(reading.trace.truncated
        ? ["El dibujo tiene muchísimas líneas: en el fondo gris faltan algunas."]
        : []),
    ]),
  ];
  const groups = doubtGroups(doubts, unanswered);
  const shown = all ? groups : groups.slice(0, FEW);
  const questions = nameQuestions(preview);

  return (
    <div className="space-y-4">
      <div>
        {size ? (
          <p className="text-base">
            Mide en total <strong className="font-semibold">{size}</strong>
          </p>
        ) : null}
        <p className="text-base">Encontré {countOf(preview.pieces)}.</p>
      </div>
      {warnings.length > 0 ? (
        <div className="bg-doubt-soft text-doubt rounded-lg p-3">
          <p className="font-semibold">Revise esto</p>
          <ul className="mt-1 max-h-56 list-disc space-y-1 overflow-y-auto pl-5">
            {warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {doubts.length > 0 ? (
        <div className="space-y-2">
          <p className="text-base font-semibold">
            {groups.length === 1
              ? "De esto no estoy seguro"
              : `De estas ${groups.length} cosas no estoy seguro`}
          </p>
          <ul className="space-y-1.5">
            {shown.map(({ piece, count }) => {
              const question = codeQuestion(piece, count);
              return (
                <li key={piece.id}>
                  <button
                    type="button"
                    aria-pressed={piece.id === selected}
                    onClick={() => onPick(piece.id)}
                    className={`min-h-12 w-full rounded-lg border px-3 py-2 text-left ${
                      piece.id === selected
                        ? "border-ink bg-paper-deep"
                        : "border-line hover:bg-paper-deep"
                    }`}
                  >
                    <span className="block font-medium">
                      {question ??
                        `${piece.name || kindName(piece.kind)}${count > 1 ? ` · hay ${count}` : ""}`}
                    </span>
                    {piece.why && !question ? (
                      <span className="text-ink-soft block">{piece.why}</span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
          {groups.length > FEW ? (
            <Button type="button" variant="ghost" onClick={() => setAll(!all)}>
              {all ? "Ver menos" : `Ver las ${groups.length}`}
            </Button>
          ) : null}
          <NamesButton questions={questions} onNames={onNames} />
        </div>
      ) : null}
    </div>
  );
}

/** Pide nombres a la IA. Solo aparece si hay equipos dudosos con algún texto de donde partir. */
function NamesButton({
  questions,
  onNames,
}: {
  questions: NameQuestion[];
  onNames: (names: Array<{ id: string; name: string | null }>) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [told, setTold] = useState<string | null>(null);
  if (questions.length === 0 && told === null) return null;

  const propose = async (): Promise<void> => {
    setBusy(true);
    setTold(null);
    const reply = await ask<{ names: Array<{ id: string; name: string | null }> }>(
      "/api/planos/importar/nombres",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: questions }),
      },
      90_000,
    );
    setBusy(false);
    if (!reply.ok) {
      setTold(reply.message);
      return;
    }
    const known = reply.data.names.filter((item) => item.name).length;
    setTold(
      known === 0
        ? "No supe el nombre de ninguno. Escríbalos usted si los conoce."
        : `Propuse ${known} de ${questions.length}. Revíselos: tóquelos para cambiarlos.`,
    );
    onNames(reply.data.names);
  };

  return (
    <div className="space-y-2">
      {questions.length > 0 ? (
        <Button
          type="button"
          variant="outline"
          className="w-full whitespace-normal"
          disabled={busy}
          onClick={() => void propose()}
        >
          {busy ? "Buscando nombres…" : "Proponer nombres con la IA"}
        </Button>
      ) : null}
      {told ? <p aria-live="polite">{told}</p> : null}
    </div>
  );
}
