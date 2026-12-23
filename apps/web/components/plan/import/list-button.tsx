"use client";

import { useRef, useState } from "react";

import type { CodeList, Listed } from "../../../lib/imports/code-names";
import { Button } from "../../ui/button";
import { PHOTO_FAILED, PhotoError, preparePhoto } from "../photo";
import { ask } from "../request";

/** Sube el listado que dice qué es cada código y cuenta qué calzó. */
export function ListButton({
  list,
  listed,
  onList,
}: {
  list: CodeList | null;
  /** Cómo calza el listado con el plano. */
  listed: Listed | null;
  onList: (list: CodeList) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const send = async (file: File): Promise<void> => {
    setBusy(true);
    setProblem(null);
    const form = new FormData();
    try {
      if (/^image\//.test(file.type) || /\.(?:hei[cf]|tiff?)$/i.test(file.name)) {
        const { blob, url } = await preparePhoto(file);
        URL.revokeObjectURL(url);
        form.set("file", blob, "listado.jpg");
      } else form.set("file", file, file.name);
    } catch (error) {
      setProblem(error instanceof PhotoError ? error.message : PHOTO_FAILED);
      setBusy(false);
      return;
    }
    const reply = await ask<CodeList>(
      "/api/planos/importar/listado",
      { method: "POST", body: form },
      130_000,
    );
    setBusy(false);
    if (reply.ok) onList(reply.data);
    else setProblem(reply.message);
  };

  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="outline"
        className="h-auto w-full py-2 whitespace-normal"
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        {busy
          ? "Leyendo el listado…"
          : list
            ? "Subir otro listado de códigos"
            : "Subir el listado de códigos"}
      </Button>
      <input
        ref={input}
        type="file"
        className="sr-only"
        tabIndex={-1}
        aria-label="Listado de códigos"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void send(file);
        }}
      />
      {problem ? (
        <p role="alert" className="text-redline">
          {problem}
        </p>
      ) : list && listed ? (
        <ListReport list={list} listed={listed} />
      ) : (
        <p className="text-ink-soft">
          El PDF, Excel o foto que dice qué es cada código. Una foto la lee la IA.
        </p>
      )}
    </div>
  );
}

export function ListReport({ list, listed }: { list: CodeList; listed: Listed }) {
  const { names, missing, unused } = listed;
  return (
    <div aria-live="polite" className="space-y-1">
      <p className="font-medium">
        {names.length === 0
          ? "El listado no calzó con ningún equipo del plano."
          : names.length === 1
            ? "El listado calza con 1 equipo."
            : `El listado calza con ${names.length} equipos.`}
        {list.photo && names.length > 0 ? " Lo leyó la IA de una foto: revíselos." : ""}
      </p>
      <Codes title="Están en el plano y no en el listado" codes={missing} />
      <Codes title="Están en el listado y no los encontré en el plano" codes={unused} />
      <Codes title="Salen con dos nombres en el listado; dígame cuál es" codes={list.unclear} />
    </div>
  );
}

function Codes({ title, codes }: { title: string; codes: readonly string[] }) {
  if (codes.length === 0) return null;
  return (
    <details>
      <summary className="min-h-11 cursor-pointer py-2.5">
        {title}: {codes.length}
      </summary>
      <p className="text-ink-soft break-words">{codes.join(", ")}</p>
    </details>
  );
}
