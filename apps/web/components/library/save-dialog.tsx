"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";

import type { Saved } from "../../lib/library/store";
import type { Candidate, Product } from "../../lib/library/types";
import { ask } from "../plan/request";
import { readDims, sameDims, type TypedDims, typedOf } from "./dims";
import { productPath } from "./library-view";
import { ActButton, buttonLook, DimsFields, FIELD, Notice } from "./parts";
import { missingText } from "./say";

/** Un archivo 3D pesa hasta 50 MB y se guardan de a uno. */
const SAVE_PATIENCE_MS = 240_000;

/** Revisar el nombre y las medidas antes de guardar. Es la persona la que decide qué entra. */
export function SaveDialog({
  search,
  option,
  candidate,
  planId,
  onSaved,
  onClose,
}: {
  search: string;
  option: number;
  candidate: Candidate;
  planId: string | null;
  onSaved: (product: Product) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [name, setName] = useState(candidate.title.slice(0, 120));
  const [typed, setTyped] = useState<TypedDims>(typedOf(candidate.dims));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const read = readDims(typed, candidate.dims);
  // Borrar una medida leída no la saca: guardaría la de la página sin decirlo.
  const erased = read.kind === "empty" && candidate.dims !== null;

  useEffect(() => {
    const box = dialog.current;
    box?.showModal();
    return () => box?.close();
  }, []);

  const save = async (): Promise<void> => {
    setBusy(true);
    setProblem(null);
    const reply = await ask<Saved>(
      "/api/libreria/guardar",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          search,
          option,
          ...(name.trim() === "" ? {} : { name: name.trim() }),
          ...(read.kind === "dims" && !sameDims(read.dims, candidate.dims)
            ? { dims: read.dims }
            : {}),
        }),
      },
      SAVE_PATIENCE_MS,
    );
    setBusy(false);
    if (!reply.ok) return setProblem(reply.message);
    setSaved(reply.data);
    onSaved(reply.data.product);
  };

  const missing = saved ? missingText(saved.missing) : null;
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        // Mientras se guarda no se cierra: no se sabría si quedó.
        if (busy) event.preventDefault();
      }}
      onClose={(event) => {
        // Un aviso atrasado de cuando se cerró para volver a abrirse no cuenta.
        if (!event.currentTarget.open) onClose();
      }}
      className="bg-sheet text-ink shadow-lift m-auto w-[min(30rem,calc(100vw-2rem))] rounded-2xl p-5 backdrop:bg-black/40"
    >
      {saved ? (
        <div className="space-y-3.5">
          <h2 id={titleId} className="text-[1.0625rem] font-semibold">
            {saved.repeated ? "Ya estaba en la librería" : "Quedó en la librería"}
          </h2>
          <p className="break-words">{saved.product.name}</p>
          {missing ? (
            <Notice tone="doubt" alert>
              {missing}
            </Notice>
          ) : null}
          {saved.needsPermission ? (
            <Notice tone="doubt" alert>
              No bajé la foto ni el 3D: {candidate.site} pide permiso escrito. Cuando lo tenga,
              anótelo en Proveedores.
            </Notice>
          ) : null}
          {saved.product.dims === null ? (
            <Notice tone="doubt">Le faltan las medidas para poder ponerlo en un plano.</Notice>
          ) : null}
          {problem ? (
            <Notice tone="bad" alert>
              {problem}
            </Notice>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {planId && saved.product.dims ? (
              <Link
                href={`/planos/${planId}?equipo=${encodeURIComponent(saved.product.id)}`}
                className={`${buttonLook("dark")} hover:bg-ink/85`}
              >
                Poner en el plano
              </Link>
            ) : null}
            <Link
              href={productPath(saved.product.id)}
              className={`${buttonLook("light")} hover:bg-paper-deep`}
            >
              Ver la ficha
            </Link>
            {missing ? (
              <ActButton disabled={busy} onClick={() => void save()}>
                {busy ? "Bajando…" : "Bajarlo de nuevo"}
              </ActButton>
            ) : null}
            <ActButton look="bare" disabled={busy} onClick={() => dialog.current?.close()}>
              Seguir buscando
            </ActButton>
          </div>
        </div>
      ) : (
        <form
          className="space-y-3.5"
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy && read.kind !== "wrong" && !erased) void save();
          }}
        >
          <div>
            <h2 id={titleId} className="text-[1.0625rem] font-semibold">
              Guardar en la librería
            </h2>
            <p className="text-ink-soft text-[0.8125rem]">De {candidate.site}</p>
          </div>
          <label className="block">
            <span className="text-ink-soft mb-1 block text-[0.8125rem]">Nombre</span>
            <input
              value={name}
              maxLength={120}
              autoComplete="off"
              disabled={busy}
              onChange={(event) => setName(event.target.value)}
              className={FIELD}
            />
          </label>
          {candidate.dimsUnclear ? (
            <Notice tone="doubt">
              La página dice más de un tamaño. Escriba el que corresponde a este equipo.
            </Notice>
          ) : candidate.dims === null ? (
            <Notice tone="doubt">
              No tengo sus medidas. Escríbalas ahora, o guárdelo así y complételas después.
            </Notice>
          ) : null}
          <DimsFields typed={typed} read={read} disabled={busy} onChange={setTyped} />
          {erased ? (
            <p role="status" className="text-redline text-[0.8125rem]">
              Escriba las medidas, o cierre y elíjalo de nuevo para volver a las de la página.
            </p>
          ) : null}
          <p className="text-ink-soft text-[0.8125rem]">
            Queda «por confirmar» hasta que alguien revise las medidas.
          </p>
          {problem ? (
            <Notice tone="bad" alert>
              {problem}
            </Notice>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <ActButton type="submit" look="dark" disabled={busy || read.kind === "wrong" || erased}>
              {busy ? "Guardando…" : "Guardar"}
            </ActButton>
            <ActButton look="bare" disabled={busy} onClick={() => dialog.current?.close()}>
              Cancelar
            </ActButton>
          </div>
        </form>
      )}
    </dialog>
  );
}
