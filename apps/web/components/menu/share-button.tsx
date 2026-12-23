"use client";

import { useRef, useState } from "react";

import { Button } from "../ui/button";
import { fileNameOf, shareFile } from "./share-file";

const TEXTS = { idle: "Compartir", busy: "Preparando…", ready: "Listo: enviar" } as const;

/** Hace el archivo y lo pasa al menú de compartir del iPad: correo, WhatsApp, AirDrop. */
export function ShareButton({
  href,
  label,
  type,
  request,
  fresh = false,
}: {
  href: string;
  label: string;
  type: string;
  /** Lo que se manda para hacer el archivo, si depende de lo que se ve al tocar. */
  request?: () => RequestInit;
  /** El archivo puede cambiar con la página abierta: se hace de nuevo en cada envío. */
  fresh?: boolean;
}) {
  const ready = useRef<File | null>(null);
  const [state, setState] = useState<keyof typeof TEXTS>("idle");
  const [problem, setProblem] = useState<string | null>(null);

  const share = async () => {
    setProblem(null);
    // Lo que se ve pudo cambiar desde la vez anterior, salvo que falte solo el segundo toque.
    if (request && state !== "ready") ready.current = null;
    setState("busy");
    try {
      if (ready.current === null) {
        const response = await fetch(href, request?.());
        // Un aviso llega como página, no como archivo.
        if (!response.ok || !response.headers.get("Content-Type")?.startsWith(type)) {
          throw new Error("no es el archivo");
        }
        const name = fileNameOf(response.headers.get("Content-Disposition"), "plano");
        ready.current = new File([await response.blob()], name, { type });
      }
      // El archivo ya está: el botón no se queda esperando a que se cierre el menú de compartir.
      setState("idle");
      const result = await shareFile(ready.current, navigator);
      if (result === "tap-again") setState("ready");
      else if (fresh) ready.current = null;
      if (result === "unsupported") {
        setProblem("Este navegador no puede compartir archivos. Ábralo o descárguelo.");
      }
    } catch {
      setState("idle");
      setProblem("No pude hacer el archivo. Vuelva a intentarlo.");
    }
  };

  const text = TEXTS[state];
  return (
    <>
      <Button
        type="button"
        variant="outline"
        aria-label={state === "idle" ? label : `${text}: ${label}`}
        disabled={state === "busy"}
        onClick={() => void share()}
        className="min-h-11 px-2 text-sm"
      >
        {text}
      </Button>
      <p
        role="status"
        className={`col-span-full text-[0.8125rem] empty:hidden ${problem ? "text-redline" : "text-ink-soft"}`}
      >
        {problem ??
          (state === "ready" ? "El archivo está listo. Toque otra vez para enviarlo." : null)}
      </p>
    </>
  );
}
