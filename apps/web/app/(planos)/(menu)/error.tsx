"use client";

import { Button } from "../../../components/ui/button";

export default function MenuError({ retry }: { retry: () => void }) {
  return (
    <div role="alert" className="bg-sheet shadow-card space-y-3 rounded-xl p-6">
      <h1 className="text-lg font-semibold">No pude cargar esta página</h1>
      <p>Puede ser la conexión. Sus planos siguen guardados.</p>
      <Button type="button" onClick={() => retry()}>
        Volver a intentar
      </Button>
    </div>
  );
}
