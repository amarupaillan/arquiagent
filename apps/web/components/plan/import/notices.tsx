import type { ReactNode } from "react";

import type { ImportPiece } from "../../../lib/imports/contract";
import type { Progress } from "../../../lib/imports/progress";
import { Button } from "../../ui/button";

/** Lo encontrado y lo que se está buscando. Solo se cuenta lo que ya llegó. */
export function stepsOf({ sheet, layers }: Progress): string[] {
  if (!sheet) return ["Abriendo la hoja…"];
  const pieces = layers.flatMap((layer) => layer.pieces);
  const count = (...kinds: ImportPiece["kind"][]): number =>
    pieces.filter((piece) => kinds.includes(piece.kind)).length;
  const done = new Set(layers.map((layer) => layer.pass));
  if (!done.has("structure")) return ["Hoja abierta.", "Buscando muros…"];
  return [
    `Muros: ${count("wall")} · Puertas, ventanas y vanos: ${count("door", "window", "pass")}`,
    done.has("equipment") ? `Equipos: ${count("equipment")}` : "Buscando equipos…",
  ];
}

export function Waiting({ slow, progress }: { slow: boolean; progress: Progress }) {
  const steps = stepsOf(progress);
  // Con la hoja ya a la vista, el aviso se corre a un lado para no taparla.
  const place = progress.sheet
    ? "items-start justify-start p-2"
    : "items-center justify-center p-6";
  return (
    <div role="status" className={`pointer-events-none absolute inset-0 z-20 flex ${place}`}>
      <div className="absolute inset-x-0 top-0 h-1 overflow-hidden">
        <div className="bg-pencil pencil-run h-full w-1/3" />
      </div>
      <p className="bg-sheet shadow-card max-w-sm rounded-xl p-4 text-center text-base">
        <strong className="block font-semibold">Leyendo el plano…</strong>
        {steps.map((step) => (
          <span key={step} className="block">
            {step}
          </span>
        ))}
        {progress.sheet ? null : (
          <span className="block">
            {slow
              ? "Sigo leyendo: tiene harto dibujo. Puede demorar un par de minutos."
              : "Puede demorar hasta un minuto."}
          </span>
        )}
      </p>
    </div>
  );
}

export const Notice = ({ children }: { children: ReactNode }) => (
  <div className="absolute inset-0 z-20 flex items-center justify-center p-6">
    <div className="bg-sheet shadow-card max-w-md space-y-3 rounded-xl p-4 text-center text-base">
      {children}
    </div>
  </div>
);

export function Problem({
  text,
  onRetry,
  onPhoto,
}: {
  text: string;
  onRetry: () => void;
  /** null: no es un PDF y no se puede mirar como foto. */
  onPhoto: (() => void) | null;
}) {
  return (
    <Notice>
      <p role="alert" className="text-redline">
        {text}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button type="button" onClick={onRetry}>
          Volver a intentar
        </Button>
        {onPhoto ? (
          <Button type="button" variant="outline" onClick={onPhoto}>
            Leerlo como una foto
          </Button>
        ) : null}
      </div>
    </Notice>
  );
}
