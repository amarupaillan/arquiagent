"use client";

import { useState } from "react";

import { PHOTO_ACCEPT, PhotoError, preparePhoto } from "../plan/photo";
import { Button } from "../ui/button";
import type { Proposal, Proposed } from "../../lib/section/proposal";

/** Subir un corte dibujado: propone la forma y las alturas, o dice qué falta. */
export function ReadSection({
  planId,
  disabled,
  onForm,
}: {
  planId: string;
  disabled: boolean;
  onForm: (form: Proposed) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  // Se fija al levantar la app: así la pantalla no pregunta nada al abrirse.
  const photo = process.env.NEXT_PUBLIC_AI_SECTION_PHOTO === "1";

  const read = async (file: File): Promise<void> => {
    setBusy(true);
    setSaid(null);
    try {
      const body = new FormData();
      if (file.name.toLowerCase().endsWith(".dxf")) {
        body.set("file", file);
      } else {
        // Se endereza, se achica y se vuelve a dibujar: así no salen la ubicación ni otros datos.
        const { blob, url } = await preparePhoto(file);
        URL.revokeObjectURL(url);
        body.set("file", blob, "corte.jpg");
      }
      const response = await fetch(`/api/planos/${planId}/corte`, { method: "POST", body });
      const answer = (await response.json()) as Proposal | { error?: { message?: string } };
      if ("kind" in answer && answer.kind === "form") {
        onForm(answer.form);
        setSaid(`Leí: ${answer.cotas} Izquierda y derecha son las del dibujo; revise en azul.`);
      } else if ("kind" in answer) {
        setSaid(answer.text);
      } else {
        setSaid(answer.error?.message ?? "No pude leer ese corte.");
      }
    } catch (error) {
      setSaid(
        error instanceof PhotoError
          ? error.message
          : "No pude leer ese corte. Vuelva a intentarlo.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pt-2">
      <Button asChild variant="outline" className="min-h-11 w-full text-sm">
        <label aria-disabled={disabled || busy}>
          {busy ? "Leyendo…" : `Leer un corte dibujado (${photo ? "DXF o foto" : "DXF"})`}
          <input
            type="file"
            accept={photo ? `.dxf,${PHOTO_ACCEPT}` : ".dxf"}
            className="sr-only"
            disabled={disabled || busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void read(file);
            }}
          />
        </label>
      </Button>
      <p role="status" className="pt-1.5 text-sm empty:hidden">
        {said}
      </p>
    </div>
  );
}
