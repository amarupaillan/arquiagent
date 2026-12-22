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
      className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-8"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !busy) void submit();
      }}
    >
      <label className="drafting-grid border-line-strong has-focus-visible:outline-ring hover:border-ink relative flex min-h-80 cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed p-6 text-center transition-colors has-focus-visible:outline-3 has-focus-visible:outline-offset-2 lg:min-h-[28rem]">
        <Step n={1} className="absolute top-4 left-4" />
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
            <span className="bg-sheet border-input shadow-card absolute bottom-4 flex min-h-12 items-center rounded-lg border px-5 font-medium">
              {preparing ? "Preparando la foto…" : "Cambiar la foto"}
            </span>
          </>
        ) : (
          <>
            <span className="bg-ink flex size-16 items-center justify-center rounded-full text-white [&_svg]:size-8">
              <CameraIcon />
            </span>
            <span className="font-plan text-2xl font-medium">
              {preparing ? "Preparando la foto…" : "Foto del croquis"}
            </span>
            <span className="text-ink-soft max-w-80 text-lg">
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

      <div className="bg-sheet shadow-card flex flex-col gap-6 rounded-xl border p-5 sm:p-6">
        <div className="space-y-2">
          <div className="flex items-center gap-3">
            <Step n={2} />
            <label htmlFor={saidId} className="block text-lg font-semibold">
              Cuénteme qué es
            </label>
          </div>
          <textarea
            id={saidId}
            value={said}
            maxLength={4000}
            rows={6}
            onChange={(event) => setSaid(event.target.value)}
            placeholder="Ej.: es la cocina de un restorán, las medidas son por dentro y la puerta de abajo es la de servicio"
            className="border-input bg-sheet placeholder:text-ink-soft/80 focus-visible:outline-ring w-full rounded-lg border p-3.5 text-lg leading-7 focus-visible:outline-3 focus-visible:outline-offset-1"
          />
          <p className="text-ink-soft text-base">Puede dictarlo con el micrófono del teclado.</p>
        </div>
        <div className="space-y-2">
          <div className="flex items-center gap-3">
            <Step n={3} />
            <label htmlFor={nameId} className="block text-lg font-semibold">
              Nombre del plano, si quiere
            </label>
          </div>
          <input
            id={nameId}
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
            placeholder="Ej.: Cocina Las Lomas"
            className="border-input bg-sheet placeholder:text-ink-soft/80 focus-visible:outline-ring min-h-12 w-full rounded-lg border px-3.5 text-lg focus-visible:outline-3 focus-visible:outline-offset-1"
          />
        </div>
        {(problem ?? photoProblem) ? (
          <p role="alert" className="bg-redline-soft text-redline rounded-lg p-3">
            {problem ?? photoProblem}
          </p>
        ) : null}
        <div className="mt-auto space-y-2">
          <Button type="submit" size="lg" disabled={!ready || busy} className="w-full">
            {busy ? "Enviando…" : "Pasar a plano"}
          </Button>
          {!ready && !busy ? (
            <p className="text-ink-soft text-center text-base">
              Falta la foto del croquis o contarme qué es.
            </p>
          ) : null}
        </div>
      </div>
    </form>
  );
}

function Step({ n, className = "" }: { n: number; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`bg-paper-deep text-ink font-plan flex size-8 shrink-0 items-center justify-center rounded-full text-lg font-medium ${className}`}
    >
      {n}
    </span>
  );
}
