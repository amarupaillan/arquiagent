import type { Doc } from "@arquiagent/plan-core";

import { CloseIcon } from "./icons";
import { describePiece } from "./pieces";

/** Una pieza de la que se está hablando. */
export interface Quoted {
  id: string;
  name: string;
  size: string;
}

/**
 * Cómo se nombra cada pieza elegida. De lo que se borró se dice cómo se llamaba, si alguna de las
 * versiones de antes la tiene.
 */
export const quotesOf = (doc: Doc, ids: readonly string[], older: Iterable<Doc> = []): Quoted[] =>
  ids.map((id) => {
    let piece = describePiece(doc, id);
    for (const old of older) piece ??= describePiece(old, id);
    return piece
      ? { id, name: piece.name, size: piece.size }
      : { id, name: "Algo que ya no está", size: "" };
  });

/** El punto vacío que tocó: lo que se diga con "acá" va ahí. */
export const SPOT: Quoted = { id: "aca", name: "Acá", size: "el punto que tocó" };

/** De qué habla lo que va a decir. La equis la suelta. */
export function QuoteBar({
  quotes,
  onForget,
}: {
  quotes: readonly Quoted[];
  onForget: (id: string) => void;
}) {
  if (quotes.length === 0) return null;
  return (
    <ul aria-label="Está hablando de" className="flex max-h-28 flex-wrap gap-2 overflow-y-auto">
      {quotes.map(({ id, name, size }) => (
        <li
          key={id}
          className="border-pencil bg-pencil-soft flex max-w-full items-center rounded-lg border-l-4 pl-3"
        >
          <span className="min-w-0 truncate text-base">
            <span className="font-semibold">{name}</span>{" "}
            <span className="text-ink-soft">{size}</span>
          </span>
          <button
            type="button"
            aria-label={`Dejar de hablar de ${name}`}
            onClick={() => onForget(id)}
            className="flex size-11 shrink-0 items-center justify-center rounded-lg"
          >
            <CloseIcon />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** La cita de un mensaje ya mandado. */
export function QuoteLine({ quotes }: { quotes: readonly Quoted[] }) {
  if (quotes.length === 0) return null;
  return (
    <p className="border-pencil text-ink-soft mb-1.5 border-l-4 pl-2 text-base">
      {quotes.map(({ name }) => name).join(", ")}
    </p>
  );
}
