"use client";

import { useId, useRef, useState } from "react";

import { type CodeList, type Listed, withColumn } from "../../../lib/imports/code-names";
import type { WrongCount } from "../../../lib/imports/sheet";
import { CODES_GUIDE } from "../../../lib/uploads/guides";
import { UploadGuideView } from "../../upload-guide";
import { Button } from "../../ui/button";
import { PHOTO_FAILED, PhotoError, preparePhoto } from "../photo";
import { ask } from "../request";

/** La ficha de equipos del plano: qué es cada código. Viene en la misma hoja, o se sube aparte. */
export function ListButton({
  list,
  listed,
  wrong,
  inPlan,
  onList,
}: {
  list: CodeList | null;
  /** Cómo calza el listado con el plano. */
  listed: Listed | null;
  /** Las cantidades de la ficha que no son las del plano. */
  wrong: readonly WrongCount[];
  /** La ficha que venía dibujada en la misma hoja. */
  inPlan: CodeList | null;
  onList: (list: CodeList) => void;
}) {
  const titleId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  /** Un listado del que falta saber qué columna trae el nombre. */
  const [unsure, setUnsure] = useState<CodeList | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const take = (next: CodeList): void => {
    setProblem(null);
    if (next.columns.length > 0) setUnsure(next);
    else onList(next);
  };

  const send = async (file: File): Promise<void> => {
    setBusy(true);
    setProblem(null);
    setUnsure(null);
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
    if (!reply.ok) setProblem(reply.message);
    else take(reply.data);
  };

  const offered = list === null && unsure === null ? inPlan : null;

  return (
    <section aria-labelledby={titleId} className="space-y-2">
      <h2 id={titleId} className="font-semibold">
        Ficha de equipos
      </h2>
      {offered ? (
        <>
          <p>{foundText(offered)}</p>
          <ul className="text-ink-soft">
            {(offered.columns[0]?.items ?? offered.items).slice(0, 3).map(({ code, name }) => (
              <li key={code}>
                {code}: {name}
              </li>
            ))}
          </ul>
          <Button
            type="button"
            className="h-auto w-full py-2 whitespace-normal"
            disabled={busy}
            onClick={() => take(offered)}
          >
            Usar esa ficha
          </Button>
        </>
      ) : null}
      <Button
        type="button"
        variant="outline"
        className="h-auto w-full py-2 whitespace-normal"
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        {busy
          ? "Leyendo la ficha…"
          : list || inPlan
            ? "Subir otra ficha"
            : "Subir la ficha de equipos"}
      </Button>
      <input
        ref={input}
        type="file"
        className="sr-only"
        tabIndex={-1}
        aria-label="Ficha de equipos"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void send(file);
        }}
      />
      {problem ? (
        <>
          <p role="alert" className="text-redline">
            {problem}
          </p>
          <UploadGuideView guide={CODES_GUIDE} />
        </>
      ) : unsure ? (
        <ColumnChoice
          list={unsure}
          onPick={(index) => {
            setUnsure(null);
            if (index === null) setProblem("No usé esa ficha. Suba una que traiga el nombre.");
            else onList(withColumn(unsure, index));
          }}
        />
      ) : list && listed ? (
        <ListReport list={list} listed={listed} wrong={wrong} />
      ) : offered ? null : (
        <>
          <p>El cuadro que dice qué equipo es cada número o código del plano.</p>
          <UploadGuideView guide={CODES_GUIDE} />
        </>
      )}
    </section>
  );
}

function foundText({ items, columns }: CodeList): string {
  const count = Math.max(items.length, ...columns.map((column) => column.items.length));
  return `Encontré una ficha en esta misma hoja, con ${count === 1 ? "1 equipo" : `${count} equipos`}.`;
}

/** Pregunta cuál columna es el nombre, con ejemplos de lo que trae cada una. */
export function ColumnChoice({
  list,
  onPick,
}: {
  list: CodeList;
  onPick: (index: number | null) => void;
}) {
  return (
    <div role="group" aria-label="Columna del nombre" className="space-y-2">
      <p className="font-medium">
        {list.columns.length === 1
          ? "¿Esto es el nombre de cada equipo?"
          : "¿Cuál de estas es el nombre del equipo?"}
      </p>
      {list.columns.map(({ title, items }, index) => (
        <Button
          key={index}
          type="button"
          variant="outline"
          className="h-auto w-full flex-col py-2 whitespace-normal"
          onClick={() => onPick(index)}
        >
          {title ? <span>{title}</span> : null}
          <span className="font-normal">
            {items
              .slice(0, 3)
              .map(({ code, name }) => `${code}: ${name}`)
              .join(" · ") || "Cada código sale con varios nombres"}
          </span>
        </Button>
      ))}
      <Button type="button" variant="ghost" onClick={() => onPick(null)}>
        Ninguna
      </Button>
    </div>
  );
}

export function ListReport({
  list,
  listed,
  wrong,
}: {
  list: CodeList;
  listed: Listed;
  wrong: readonly WrongCount[];
}) {
  const { names, missing, unused } = listed;
  return (
    <div aria-live="polite" className="space-y-1">
      <p className="font-medium">
        {names.length === 0
          ? "La ficha no calzó con ningún equipo del plano."
          : names.length === 1
            ? "La ficha calza con 1 equipo."
            : `La ficha calza con ${names.length} equipos.`}
        {list.photo && names.length > 0 ? " Lo leyó la IA de una foto: revíselos." : ""}
      </p>
      {wrong.length > 0 ? (
        <details>
          <summary className="min-h-11 cursor-pointer py-2.5">
            Cantidades que no cuadran: {wrong.length}
          </summary>
          <ul className="text-ink-soft space-y-1">
            {wrong.map(({ code, name, sheet, plan }) => (
              <li key={code}>
                {code}, {name}: la ficha dice {sheet} y en el plano hay {plan}.
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <Codes title="Están en el plano y no en la ficha" codes={missing} />
      <Codes title="Están en la ficha y no los encontré en el plano" codes={unused} />
      <Codes title="Salen con dos nombres en la ficha; dígame cuál es" codes={list.unclear} />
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
