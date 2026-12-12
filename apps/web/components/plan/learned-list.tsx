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
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            startTransition(async () => {
              const failure = await remember(text);
              setProblem(failure);
              if (failure === null) setText("");
            });
          }}
        >
          <label htmlFor={fieldId} className="block font-medium">
            Enséñeme algo
          </label>
          <div className="flex gap-2">
            <input
              id={fieldId}
              value={text}
              maxLength={240}
              onChange={(event) => setText(event.target.value)}
              placeholder="Ej.: LF es lavafondos"
              className="border-input bg-sheet focus-visible:outline-ring min-h-12 min-w-0 flex-1 rounded-lg border px-3 text-lg focus-visible:outline-2"
            />
            <Button type="submit" size="touch" disabled={busy || text.trim() === ""}>
              Guardar
            </Button>
          </div>
        </form>
      ) : null}
      {problem ? (
        <p role="alert" className="text-redline">
          {problem}
        </p>
      ) : null}
      {notes.length === 0 ? (
        <p className="border-line rounded-lg border border-dashed p-6">
          Todavía nada. Cuando me corrija algo que sirva para otros croquis, le voy a preguntar si
          lo recuerdo.
        </p>
      ) : (
        <ul className="bg-sheet border-line divide-line divide-y rounded-lg border">
          {notes.map((note) => (
            <li key={note.id} className="flex items-center gap-3 px-4 py-2">
              <span className="min-w-0 flex-1 break-words">{note.text}</span>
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
