"use client";

import { useId, useState } from "react";

import type { ImportPiece, LooseText } from "../../../lib/imports/contract";
import { Button } from "../../ui/button";
import type { Reply } from "./edits";
import { NameChips } from "./name-chips";
import { FIELD } from "./scale-panel";

const WIDE = "h-auto w-full py-2 whitespace-normal";

/** Para empezar a contestar lo que no se entendió. */
export function AskButton({
  open,
  answered,
  onStart,
}: {
  open: number;
  /** Cuántas ya contestó. */
  answered: number;
  onStart: () => void;
}) {
  if (open === 0) {
    return answered > 0 ? <p className="font-medium">Contestó todas las preguntas.</p> : null;
  }
  return (
    <Button type="button" variant="outline" className={WIDE} onClick={onStart}>
      {open === 1 ? "Tengo una pregunta del plano" : `Tengo ${open} preguntas del plano`}
    </Button>
  );
}

/** Lo escrito que no se pudo unir a una pieza, de a una pregunta. En el plano se ve dónde está. */
export function QuestionCard({
  question,
  left,
  beside,
  names,
  aiming,
  onAim,
  onAnswer,
  onLater,
  onClose,
}: {
  question: LooseText;
  /** Cuántas quedan, con esta. */
  left: number;
  /** Los equipos que están junto a ese texto. */
  beside: readonly ImportPiece[];
  names: readonly string[];
  /** Está por tocar el equipo en el plano. */
  aiming: boolean;
  onAim: (aiming: boolean) => void;
  onAnswer: (reply: Reply) => void;
  onLater: () => void;
  onClose: () => void;
}) {
  return (
    <section
      aria-label="Pregunta del plano"
      className="bg-sheet shadow-card space-y-3 rounded-xl p-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-ink-soft min-w-32 flex-1">
          {left === 1 ? "Queda 1 pregunta" : `Quedan ${left} preguntas`}
        </p>
        {left > 1 ? (
          <Button type="button" variant="ghost" onClick={onLater}>
            Después
          </Button>
        ) : null}
        <Button type="button" variant="ghost" onClick={onClose}>
          Cerrar
        </Button>
      </div>
      <p className="text-base font-semibold" aria-live="polite">
        {question.text}
        {question.at.length > 1 ? ` Está ${question.at.length} veces.` : ""}
      </p>
      {aiming ? (
        <div className="space-y-2">
          <p role="status">Toque en el plano el equipo que corresponde.</p>
          <Button type="button" variant="outline" onClick={() => onAim(false)}>
            Volver a las opciones
          </Button>
        </div>
      ) : (
        <Options
          question={question}
          beside={beside}
          names={names}
          onAim={() => onAim(true)}
          onAnswer={onAnswer}
        />
      )}
    </section>
  );
}

function Options({
  question,
  beside,
  names,
  onAim,
  onAnswer,
}: {
  question: LooseText;
  beside: readonly ImportPiece[];
  names: readonly string[];
  onAim: () => void;
  onAnswer: (reply: Reply) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const field = useId();
  const many = question.at.length > 1;
  if (adding) {
    return (
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onAnswer({ as: "missing", name });
        }}
      >
        <NameChips names={names} onPick={(picked) => onAnswer({ as: "missing", name: picked })} />
        <label htmlFor={field} className="block font-medium">
          Otro nombre, si quiere
        </label>
        <input
          id={field}
          value={name}
          maxLength={120}
          autoComplete="off"
          onChange={(event) => setName(event.target.value)}
          className={FIELD}
        />
        <p className="text-ink-soft">Lo pondré de 60 × 60 cm, por revisar.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="submit">{name.trim() ? "Agregarlo" : "Agregarlo sin nombre"}</Button>
          <Button type="button" variant="outline" onClick={() => setAdding(false)}>
            Volver
          </Button>
        </div>
      </form>
    );
  }
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {beside.length > 0 ? (
        <Button
          type="button"
          className={WIDE}
          onClick={() => onAnswer({ as: "piece", ids: beside.map((piece) => piece.id) })}
        >
          {many
            ? "Es el equipo que está al lado de cada uno"
            : `Es el equipo de al lado${beside[0]?.name && beside[0].name !== "Equipo" ? `: ${beside[0].name}` : ""}`}
        </Button>
      ) : null}
      {many ? null : (
        <Button type="button" variant="outline" className={WIDE} onClick={onAim}>
          Es otro equipo: lo toco en el plano
        </Button>
      )}
      <Button type="button" variant="outline" className={WIDE} onClick={() => setAdding(true)}>
        {many ? "Son equipos que faltan" : "Es un equipo que falta"}
      </Button>
      {question.kind === "text" ? (
        <Button
          type="button"
          variant="outline"
          className={WIDE}
          onClick={() => onAnswer({ as: "note" })}
        >
          Dejarlo escrito en el plano
        </Button>
      ) : null}
      <Button
        type="button"
        variant="outline"
        className={WIDE}
        onClick={() => onAnswer({ as: "nothing" })}
      >
        No hace falta
      </Button>
    </div>
  );
}
