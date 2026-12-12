"use client";

import { Button } from "../../components/ui/button";

export default function PlansError({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-start justify-center gap-4 p-6">
      <h1 className="text-2xl font-semibold">No pude cargar esta página</h1>
      <p>Puede ser la conexión. Sus planos siguen guardados.</p>
      <Button type="button" size="touch" onClick={reset}>
        Volver a intentar
      </Button>
    </main>
  );
}
