"use client";

import { useId, useRef } from "react";

import { Button } from "../ui/button";

/**
 * Formulario normal, no fetch: así el iPad abre o guarda el archivo como cualquier otro. El PDF se
 * abre en otra pestaña; el DXF y el IFC se descargan sin salir de aquí. Con una propuesta sin responder pregunta
 * antes si va o no va (D53): sacar un archivo nunca la acepta en silencio.
 */
export function ExportButton({
  planId,
  seen,
  format,
  disabled,
  pending,
  savedPlan,
  onExport,
}: {
  planId: string;
  seen: string;
  format: "pdf" | "dxf" | "ifc";
  disabled: boolean;
  /** Hay una propuesta sin responder. */
  pending: boolean;
  /** Ya hay un plano aceptado: el archivo puede salir sin la propuesta. */
  savedPlan: boolean;
  /** Se aceptó la propuesta para que vaya en el archivo. */
  onExport: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const face = (
    <>
      <span className="max-xl:hidden">{format === "pdf" ? "Abrir" : "Descargar"}</span>
      {format.toUpperCase()}
    </>
  );
  const look = {
    variant: "outline",
    disabled,
    className: "border-ink/14 px-3",
    "aria-label": format === "pdf" ? "Abrir PDF" : `Descargar ${format.toUpperCase()}`,
    title: {
      pdf: "Se abre en otra pestaña",
      dxf: "Se descarga al iPad",
      ifc: "Modelo BIM, para Revit, ArchiCAD o un visor IFC",
    }[format],
  } as const;
  const form = {
    method: "post",
    action: `/api/planos/${planId}/exportar`,
    target: format === "pdf" ? "_blank" : undefined,
  } as const;
  const fields = (
    <>
      <input type="hidden" name="formato" value={format} />
      <input type="hidden" name="seen" value={seen} />
    </>
  );
  if (!pending) {
    return (
      <form {...form}>
        {fields}
        <Button type="submit" {...look}>
          {face}
        </Button>
      </form>
    );
  }
  return (
    <>
      <Button
        type="button"
        aria-haspopup="dialog"
        {...look}
        onClick={() => dialog.current?.showModal()}
      >
        {face}
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-text`}
        className="bg-sheet text-ink shadow-lift m-auto w-[min(28rem,calc(100vw-2rem))] rounded-xl p-5 backdrop:bg-black/60"
      >
        <form
          {...form}
          onSubmit={(event) => {
            const button = (event.nativeEvent as SubmitEvent).submitter;
            if (button instanceof HTMLButtonElement && button.value === "con") onExport();
            dialog.current?.close();
          }}
        >
          {fields}
          <h2 id={`${id}-title`} className="text-xl font-semibold">
            ¿Va con el cambio o sin él?
          </h2>
          <p id={`${id}-text`} className="text-ink-soft mt-1.5">
            {savedPlan
              ? "Hay un cambio sin responder. Con el cambio, queda aceptado en el plano. Sin él, sale el plano como estaba y el cambio sigue esperando su respuesta."
              : "Este plano todavía es una propuesta. Para sacar el archivo hay que aceptarla."}
          </p>
          <div className="mt-5 grid gap-2">
            <Button type="submit" name="cambio" value="con">
              Con el cambio
            </Button>
            {savedPlan ? (
              <Button type="submit" name="cambio" value="sin" variant="outline">
                Sin el cambio
              </Button>
            ) : null}
            <Button type="button" variant="ghost" onClick={() => dialog.current?.close()}>
              Cancelar
            </Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
