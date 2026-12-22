"use client";

import { useId, useState, useTransition } from "react";

import type { LearnedNote } from "../../lib/plans/store";
import { Button } from "../ui/button";

interface LearnedListProps {
  notes: LearnedNote[];
  canEdit: boolean;
  remember: (text: string) => Promise<string | null>;
  forget: (id: string) => Promise<string | null>;
}

export function LearnedList({ notes, canEdit, remember, forget }: LearnedListProps) {
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();
  const fieldId = useId();

  return (
    <div className="space-y-6">
      {canEdit ? (
        <form
          className="bg-sheet shadow-card space-y-3 rounded-xl border p-5 sm:p-6"
          onSubmit={(event) => {
            event.preventDefault();
            startTransition(async () => {
              const failure = await remember(text);
              setProblem(failure);
              if (failure === null) setText("");
            });
          }}
        >
          <label htmlFor={fieldId} className="block text-lg font-semibold">
            Enséñeme algo
          </label>
          <div className="flex gap-2">
            <input
              id={fieldId}
              value={text}
              maxLength={240}
              onChange={(event) => setText(event.target.value)}
              placeholder="Ej.: LF es lavafondos"
              className="border-input bg-sheet placeholder:text-ink-soft/80 focus-visible:outline-ring min-h-12 min-w-0 flex-1 rounded-lg border px-3.5 text-lg focus-visible:outline-3 focus-visible:outline-offset-1"
            />
            <Button type="submit" size="touch" disabled={busy || text.trim() === ""}>
              Guardar
            </Button>
          </div>
          <p className="text-ink-soft text-base">
            Una palabra suya, un símbolo o una costumbre. La uso en todos los croquis.
          </p>
        </form>
      ) : null}
      {problem ? (
        <p role="alert" className="bg-redline-soft text-redline rounded-lg p-3">
          {problem}
        </p>
      ) : null}
      {notes.length === 0 ? (
        <p className="border-line-strong text-ink-soft rounded-xl border border-dashed p-6 text-lg">
          Todavía nada. Cuando me corrija algo que sirva para otros croquis, le voy a preguntar si
          lo recuerdo.
        </p>
      ) : (
        <ul className="bg-sheet border-line divide-line shadow-card divide-y rounded-xl border">
          {notes.map((note) => (
            <li key={note.id} className="flex items-center gap-3 py-2 pr-2 pl-5">
              <span className="min-w-0 flex-1 text-lg break-words">{note.text}</span>
              {canEdit ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="touch"
                  disabled={busy}
                  aria-label={`Olvidar: ${note.text}`}
                  onClick={() =>
                    startTransition(async () => {
                      setProblem(await forget(note.id));
                    })
                  }
                >
                  Olvidar
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
