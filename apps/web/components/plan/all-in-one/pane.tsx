import type { ReactNode } from "react";

import { Button } from "../../ui/button";

/** Lo que dice un recuadro, debajo del dibujo: nunca lo tapa. */
export function PaneNote({ children }: { children: ReactNode }) {
  return (
    <div className="border-line flex shrink-0 flex-wrap items-center gap-2 border-t py-0.5 pr-0.5 pl-3 text-base">
      {children}
    </div>
  );
}

/** Todavía no hay nada que mostrar ahí: dice cómo ponerlo. */
export function EmptyPane({
  text,
  action,
}: {
  text: string;
  action: { label: string; run: () => void } | null;
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-center">
      <p className="text-ink-soft max-w-xs text-lg">{text}</p>
      {action ? (
        <Button type="button" variant="outline" onClick={action.run}>
          {action.label}
        </Button>
      ) : null}
    </div>
  );
}
