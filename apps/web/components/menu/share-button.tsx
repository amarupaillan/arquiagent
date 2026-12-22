"use client";

import { useRef, useState } from "react";

import { Button } from "../ui/button";
import { fileNameOf, shareFile } from "./share-file";

/** Hace el archivo y lo pasa al menú de compartir del iPad: correo, WhatsApp, AirDrop. */
export function ShareButton({ href, label, type }: { href: string; label: string; type: string }) {
  const ready = useRef<File | null>(null);
  const [state, setState] = useState<"idle" | "busy" | "ready">("idle");
  const [problem, setProblem] = useState<string | null>(null);

  const share = async () => {
    setProblem(null);
    setState("busy");
    try {
      if (ready.current === null) {
        const response = await fetch(href);
        // Un aviso llega como página, no como archivo.
        if (!response.ok || !response.headers.get("Content-Type")?.startsWith(type)) {
          throw new Error("no es el archivo");
        }
        const name = fileNameOf(response.headers.get("Content-Disposition"), "plano");
        ready.current = new File([await response.blob()], name, { type });
      }
      const result = await shareFile(ready.current, navigator);
      setState(result === "tap-again" ? "ready" : "idle");
      if (result === "unsupported") {
        setProblem("Este navegador no puede compartir archivos. Ábralo o descárguelo.");
      }
    } catch {
      setState("idle");
      setProblem("No pude hacer el archivo. Vuelva a intentarlo.");
    }
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        aria-label={label}
        disabled={state === "busy"}
        onClick={() => void share()}
        className="min-h-11 px-2 text-sm"
      >
        {state === "busy" ? "Preparando…" : state === "ready" ? "Listo: enviar" : "Compartir"}
      </Button>
      <p role="status" className="text-redline col-span-full text-[0.8125rem] empty:hidden">
        {problem}
      </p>
    </>
  );
}
