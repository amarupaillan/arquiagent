"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";

import {
  type CadKind,
  fileKind,
  HEAD_BYTES,
  IMPORT_MAX_BYTES,
  NOT_CAD,
  isCad,
  refusal,
  TOO_BIG,
} from "../../lib/imports/file-kind";
import { DWF_FAILED, howToExport } from "../../lib/imports/formats";
import { PLAN_GUIDE } from "../../lib/uploads/guides";
import { Button } from "../ui/button";
import { UploadGuideView } from "../upload-guide";
import { CameraIcon } from "./icons";
import { ImportScreen } from "./import/import-screen";
import { ask, messageForm } from "./request";
import { usePhoto } from "./use-photo";

/** `folder`: el proyecto donde queda. Sin él, es un plano suelto. */
export function NewPlanForm({ folder }: { folder?: string }) {
  const router = useRouter();
  const { photo, preparing, problem: photoProblem, choose, clear } = usePhoto();
  /** Plano de CAD elegido: tiene su propia pantalla. */
  const [cad, setCad] = useState<{ file: File; kind: CadKind } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [converting, setConverting] = useState(false);
  /** Vale el último archivo que se eligió. */
  const turn = useRef(0);
  const [busy, setBusy] = useState(false);
  // Si el primer intento creó el plano pero no pudo mandar el croquis, el siguiente sigue en ese.
  const [plan, setPlan] = useState<string | null>(null);
  const saidId = useId();
  const nameId = useId();
  const ready = !preparing && !converting && (photo !== null || said.trim() !== "");

  const submit = async (): Promise<void> => {
    setProblem(null);
    setBusy(true);
    const body = messageForm({ said, name: name.trim(), photo: photo?.blob ?? null, plan });
    if (folder) body.set("folder", folder);
    const reply = await ask<{ id: string }>("/api/planos", { method: "POST", body });
    if (!reply.ok) {
      setPlan(reply.data.id ?? plan);
      setProblem(reply.message);
      setBusy(false);
      return;
    }
    router.push(`/planos/${reply.data.id}`);
  };

  const pick = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    turn.current += 1;
    const mine = turn.current;
    setConverting(false);
    setProblem(null);
    setNotice(null);
    const head = await file
      .slice(0, HEAD_BYTES)
      .arrayBuffer()
      .catch(() => null);
    if (mine !== turn.current) return;
    if (head === null)
      return setProblem(
        "No pude abrir ese archivo: ya no está donde lo eligió, o no ha bajado de la nube. Ábralo una vez en Archivos y elíjalo de nuevo.",
      );
    const bytes = new Uint8Array(head);
    const kind = fileKind(bytes, file.name);
    if (kind === "dwf") return await pickDwf(file, mine);
    const cadName = /\.(?:pdf|dxf|dwg|dwf|dwfx|svg)$/i.test(file.name);
    const text = Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
    if (isCad(kind) || cadName || file.size === 0 || howToExport(text, file.name) !== null) {
      const why = refusal(kind, file.size, bytes, file.name);
      if (why !== null) return setProblem(why);
      if (isCad(kind)) {
        clear();
        setCad({ file, kind });
      }
      return;
    }
    // Un Word o un video no es una foto dañada: se dice qué sí sirve.
    if (kind === "other" && file.type !== "" && !file.type.startsWith("image/"))
      return setProblem(NOT_CAD);
    await choose(file);
  };

  const pickDwf = async (file: File, mine: number): Promise<void> => {
    if (file.size > IMPORT_MAX_BYTES) return setProblem(TOO_BIG);
    setConverting(true);
    // El conversor se baja al usarlo: sin red también puede fallar eso.
    const pdf = await import("../../lib/imports/dwf")
      .then(({ dwfToPdf }) => dwfToPdf(file))
      .catch(() => null);
    if (mine !== turn.current) return;
    setConverting(false);
    if (pdf === null) return setProblem(DWF_FAILED);
    clear();
    setCad({ file: pdf, kind: "pdf" });
  };

  if (cad) {
    return (
      <ImportScreen
        file={cad.file}
        kind={cad.kind}
        folder={folder}
        name={name}
        onName={setName}
        onOther={() => setCad(null)}
        onPhoto={(page, scanned) => {
          setCad(null);
          setNotice(
            `${scanned ? "Este archivo es una imagen escaneada: lo voy a leer" : "Voy a leer este archivo"} como una foto. Revise bien las medidas.`,
          );
          void choose(cad.file, page);
        }}
      />
    );
  }

  return (
    <form
      className="grid gap-3.5 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !busy) void submit();
      }}
    >
      <div className="grid min-w-0 content-start gap-3.5">
        <label className="drafting-grid border-line-strong has-focus-visible:outline-ring hover:border-ink relative flex min-h-72 cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border border-dashed p-6 text-center transition-colors has-focus-visible:outline-3 has-focus-visible:outline-offset-2">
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
                {preparing ? "Preparando la foto…" : "Elegir otro archivo"}
              </span>
            </>
          ) : (
            <>
              <span className="acento flex size-13 items-center justify-center rounded-full [&_svg]:size-6">
                <CameraIcon />
              </span>
              <span className="text-lg font-semibold">
                {converting
                  ? "Convirtiendo el DWF…"
                  : preparing
                    ? "Preparando la foto…"
                    : "Foto del croquis o plano de su CAD"}
              </span>
              <span className="text-ink-soft max-w-80">
                Si es una foto, sáquela derecha y con buena luz. Si es de un CAD, el PDF entra con
                sus medidas.
              </span>
            </>
          )}
          <input
            type="file"
            // Sin `accept`: Safari no conoce los .dxf y con cualquier lista puede dejarlos en gris. Qué es
            // cada archivo se ve por su contenido (`fileKind`).
            className="sr-only"
            aria-label="Foto del croquis o plano de su CAD"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              void pick(file);
            }}
          />
        </label>
        <div className="bg-sheet shadow-card p-4">
          <h2 className="mb-3 text-base font-semibold">Qué archivo subir</h2>
          <UploadGuideView guide={PLAN_GUIDE} />
        </div>
      </div>

      <div className="bg-sheet shadow-card flex flex-col lg:self-start gap-5 rounded-xl p-4">
        <div className="space-y-2">
          <div className="flex items-center gap-2.5">
            <Step n={2} />
            <label htmlFor={saidId} className="block text-base font-semibold">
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
            className="border-input bg-sheet placeholder:text-ink-soft/80 focus-visible:outline-ring w-full rounded-lg border p-3 text-base leading-6 focus-visible:outline-3 focus-visible:outline-offset-1"
          />
          <p className="text-ink-soft">Puede dictarlo con el micrófono del teclado.</p>
        </div>
        <div className="space-y-2">
          <div className="flex items-center gap-2.5">
            <Step n={3} />
            <label htmlFor={nameId} className="block text-base font-semibold">
              Nombre del plano, si quiere
            </label>
          </div>
          <input
            id={nameId}
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
            placeholder="Ej.: Cocina Las Lomas"
            className="border-input bg-sheet placeholder:text-ink-soft/80 focus-visible:outline-ring min-h-11 w-full rounded-lg border px-3 text-base focus-visible:outline-3 focus-visible:outline-offset-1"
          />
        </div>
        {notice ? <p className="bg-doubt-soft text-doubt rounded-lg p-3">{notice}</p> : null}
        {(problem ?? photoProblem) ? (
          <p role="alert" className="bg-redline-soft text-redline rounded-lg p-3">
            {problem ?? photoProblem}
          </p>
        ) : null}
        <div className="mt-auto space-y-2">
          <Button type="submit" size="lg" disabled={!ready || busy} className="w-full">
            {busy ? "Enviando…" : "Pasar a plano"}
          </Button>
          {!ready && !busy && !converting ? (
            <p className="text-ink-soft text-center">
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
      className={`bg-paper-deep text-ink font-plan flex size-6 shrink-0 items-center justify-center rounded-full text-sm font-medium ${className}`}
    >
      {n}
    </span>
  );
}
