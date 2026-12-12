"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { Button } from "../ui/button";
import { CameraIcon } from "./icons";
import { PHOTO_ACCEPT } from "./photo";
import { ask, messageForm } from "./request";
import { usePhoto } from "./use-photo";

export function NewPlanForm() {
  const router = useRouter();
  const { photo, preparing, problem: photoProblem, choose } = usePhoto();
  const [said, setSaid] = useState("");
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Si el primer intento creó el plano pero no pudo mandar el croquis, el siguiente sigue en ese.
  const [plan, setPlan] = useState<string | null>(null);
  const saidId = useId();
  const nameId = useId();
  const ready = !preparing && (photo !== null || said.trim() !== "");

  const submit = async (): Promise<void> => {
    setProblem(null);
    setBusy(true);
    const reply = await ask<{ id: string }>("/api/planos", {
      method: "POST",
      body: messageForm({ said, name: name.trim(), photo: photo?.blob ?? null, plan }),
    });
    if (!reply.ok) {
      setPlan(reply.data.id ?? plan);
      setProblem(reply.message);
      setBusy(false);
      return;
    }
    router.push(`/planos/${reply.data.id}`);
  };

  return (
    <form
      className="grid gap-6 lg:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !busy) void submit();
      }}
    >
      <label className="border-ink bg-sheet has-focus-visible:outline-ring hover:bg-muted relative flex min-h-72 cursor-pointer flex-col items-center justify-center gap-3 border-2 border-dashed p-6 text-center has-focus-visible:outline-3 lg:min-h-96">
        {photo ? (
          <>
            <Image
              src={photo.url}
              alt="Foto del croquis"
              unoptimized
              fill
              sizes="100vw"
              className="object-contain p-3 pb-16"
            />
            <span className="bg-sheet border-line absolute bottom-3 rounded-lg border px-4 py-2.5 font-medium">
              {preparing ? "Preparando la foto…" : "Cambiar la foto"}
            </span>
          </>
        ) : (
          <>
            <CameraIcon />
            <span className="text-lg font-semibold">
              {preparing ? "Preparando la foto…" : "Foto del croquis"}
            </span>
            <span className="text-ink-soft max-w-72">
              Saque una foto derecha y con buena luz, o elija una imagen o PDF del iPad.
            </span>
          </>
        )}
        <input
          type="file"
          accept={PHOTO_ACCEPT}
          className="sr-only"
          aria-label="Foto del croquis"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            void choose(file);
          }}
        />
      </label>

      <div className="flex flex-col gap-5">
        <div className="space-y-2">
          <label htmlFor={saidId} className="block font-medium">
            Cuénteme qué es
          </label>
          <textarea
            id={saidId}
            value={said}
            maxLength={4000}
            rows={6}
            onChange={(event) => setSaid(event.target.value)}
            placeholder="Ej.: es la cocina de un restorán, las medidas son por dentro y la puerta de abajo es la de servicio"
            className="border-input bg-sheet focus-visible:outline-ring w-full rounded-lg border p-3 text-lg leading-7 focus-visible:outline-2"
          />
          <p className="text-ink-soft text-base">Puede dictarlo con el micrófono del teclado.</p>
        </div>
        <div className="space-y-2">
          <label htmlFor={nameId} className="block font-medium">
            Nombre del plano, si quiere
          </label>
          <input
            id={nameId}
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
            placeholder="Ej.: Cocina Las Lomas"
            className="border-input bg-sheet focus-visible:outline-ring min-h-12 w-full rounded-lg border px-3 text-lg focus-visible:outline-2"
          />
        </div>
        {(problem ?? photoProblem) ? (
          <p role="alert" className="bg-redline-soft text-redline rounded-lg p-3">
            {problem ?? photoProblem}
          </p>
        ) : null}
        <Button type="submit" size="touch" disabled={!ready || busy} className="min-h-14 text-lg">
          {busy ? "Enviando…" : "Pasar a plano"}
        </Button>
      </div>
    </form>
  );
}
