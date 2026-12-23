"use client";

import type { Doc, Drawing } from "@arquiagent/plan-core";
import { useMemo } from "react";

import { describePiece, type PieceKind, piecesOf } from "../pieces";

const GROUPS: ReadonlyArray<[string, readonly PieceKind[]]> = [
  ["Equipos", ["equipment"]],
  ["Puertas y ventanas", ["opening"]],
  ["Pilares, ductos y cenefas", ["element", "soffit"]],
  ["Muros", ["wall"]],
  ["Recintos", ["space"]],
];

/** Todo lo que hay en el plano, por su nombre. Sirve para elegir lo que cuesta tocar en el dibujo. */
export function PieceList({
  doc,
  drawing,
  selected,
  onPick,
}: {
  doc: Doc;
  drawing: Drawing;
  selected: readonly string[];
  /** null: la lista se lee, pero no elige. */
  onPick: ((id: string) => void) | null;
}) {
  const pieces = useMemo(() => piecesOf(doc, drawing), [doc, drawing]);
  return GROUPS.map(([title, kinds]) => {
    const mine = pieces.filter((piece) => kinds.includes(piece.kind));
    if (mine.length === 0) return null;
    return (
      <section key={title} aria-label={title} className="pb-3">
        <h3 className="text-ink-soft flex justify-between px-1.5 pb-0.5 text-sm">
          {title} <span>{mine.length}</span>
        </h3>
        <ul>
          {mine.map((piece) => {
            const info = describePiece(doc, piece.id);
            const on = selected.includes(piece.id);
            return info ? (
              <li key={piece.id}>
                <button
                  type="button"
                  disabled={onPick === null}
                  aria-pressed={on}
                  onClick={() => onPick?.(piece.id)}
                  className={`flex min-h-10 w-full flex-wrap items-center gap-x-2 rounded-lg px-1.5 py-1 text-left pointer-coarse:min-h-12 ${
                    on ? "bg-pencil-soft text-pencil" : "enabled:hover:bg-ink/5"
                  }`}
                >
                  <span className="min-w-0 flex-1 truncate font-medium">{info.name}</span>
                  <span
                    className={`shrink-0 text-sm ${info.assumed ? "text-doubt" : "text-ink-soft"}`}
                  >
                    {info.assumed ? "≈ " : ""}
                    {info.size}
                  </span>
                </button>
              </li>
            ) : null;
          })}
        </ul>
      </section>
    );
  });
}
