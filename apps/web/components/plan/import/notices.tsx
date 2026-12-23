import type { ReactNode } from "react";

import { Button } from "../../ui/button";

export function Waiting({ slow }: { slow: boolean }) {
  return (
    <div role="status" className="absolute inset-0 z-20 flex items-center justify-center p-6">
      <div className="absolute inset-x-0 top-0 h-1 overflow-hidden">
        <div className="bg-pencil pencil-run h-full w-1/3" />
      </div>
      <p className="bg-sheet shadow-card max-w-sm rounded-xl p-4 text-center text-base">
        <strong className="block font-semibold">Leyendo el plano…</strong>
        {slow
          ? "Sigo leyendo: tiene harto dibujo. Puede demorar un par de minutos."
          : "Puede demorar hasta un minuto."}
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
