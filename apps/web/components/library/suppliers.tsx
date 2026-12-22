"use client";

import { useState } from "react";

import type { Unsure } from "../../lib/library/supplier-store";
import type { Supplier } from "../../lib/library/suppliers";
import { MenuIcon } from "../menu/icons";
import { ask } from "../plan/request";
import { ActButton, FIELD, Notice } from "./parts";
import { unsureText } from "./say";

interface Added {
  added: Supplier | null;
  unsure: Unsure | null;
}
const add = (body: { name?: string; site?: string }) =>
  // Sin dirección el servidor puede tener que buscarla en internet.
  ask<Added>(
    "/api/libreria/proveedores",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    120_000,
  );

/** Las empresas en cuyos sitios se busca: agregar, y quitar tocando la equis. */
export function SupplierPanel({
  suppliers,
  suggested,
  onAdded,
  onRemoved,
}: {
  suppliers: readonly Supplier[];
  suggested: readonly Supplier[];
  onAdded: (supplier: Supplier) => void;
  onRemoved: (supplier: Supplier) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const [adding, setAdding] = useState(false);

  const remove = async (supplier: Supplier): Promise<void> => {
    setBusy(supplier.site);
    setProblem(null);
    setSaid("");
    const reply = await ask(`/api/libreria/proveedores/${encodeURIComponent(supplier.site)}`, {
      method: "DELETE",
    });
    setBusy(null);
    // Si ya no estaba, quedó como se pidió.
    if (!reply.ok && reply.code !== "NOT_FOUND") return setProblem(reply.message);
    onRemoved(supplier);
    setSaid(`Quité ${supplier.name}. Lo que guardó de esa empresa sigue en la librería.`);
  };
  const suggest = async ({ name, site }: Supplier): Promise<void> => {
    setBusy(site);
    setProblem(null);
    setSaid("");
    const reply = await add({ name, site });
    setBusy(null);
    if (!reply.ok) return setProblem(reply.message);
    if (reply.data.added) onAdded(reply.data.added);
  };

  return (
    <section aria-label="Sus empresas" className="bg-sheet shadow-card space-y-2.5 rounded-xl p-3">
      <div>
        <h2 className="text-[0.9375rem] font-semibold tracking-tight">Sus empresas</h2>
        <p className="text-ink-soft text-[0.8125rem]">
          {suppliers.length === 0
            ? "Dígalas de una vez en la caja de arriba: «Estas son las empresas: True, Rational y Unox»."
            : "Primero busco en sus sitios."}
        </p>
      </div>
      <ul className="flex flex-wrap gap-2">
        {suppliers.map((supplier) => (
          <li
            key={supplier.site}
            className="border-line flex min-h-11 items-center rounded-lg border pl-3"
          >
            <span>
              <span className="font-medium">{supplier.name}</span>{" "}
              <span className="text-ink-soft text-[0.8125rem]">{supplier.site}</span>
            </span>
            <button
              type="button"
              aria-label={`Quitar ${supplier.name}`}
              disabled={busy !== null}
              onClick={() => void remove(supplier)}
              className="text-ink-soft hover:text-ink grid size-11 place-items-center rounded-lg disabled:opacity-45"
            >
              <MenuIcon name="close" />
            </button>
          </li>
        ))}
        {suggested.map((supplier) => (
          <li key={supplier.site}>
            <ActButton
              icon="plus"
              aria-label={`Agregar ${supplier.name}`}
              disabled={busy !== null}
              className="border-dashed"
              onClick={() => void suggest(supplier)}
            >
              {supplier.name}
            </ActButton>
          </li>
        ))}
        {adding ? null : (
          <li>
            <ActButton icon="plus" className="border-dashed" onClick={() => setAdding(true)}>
              Otra empresa
            </ActButton>
          </li>
        )}
      </ul>
      {adding ? (
        <AddSupplier
          name=""
          onAdded={(supplier) => {
            setAdding(false);
            onAdded(supplier);
          }}
          onCancel={() => setAdding(false)}
        />
      ) : null}
      {problem ? (
        <Notice tone="bad" alert>
          {problem}
        </Notice>
      ) : null}
      <p role="status" className={said ? "text-ink-soft" : "sr-only"}>
        {said}
      </p>
    </section>
  );
}

/** Agrega una empresa por su nombre. La dirección es opcional: si no se sabe, se propone. */
function AddSupplier({
  name: first,
  onAdded,
  onCancel,
}: {
  name: string;
  onAdded: (supplier: Supplier) => void;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(first);
  const [site, setSite] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [unsure, setUnsure] = useState<Unsure | null>(null);

  const send = async (at: string): Promise<void> => {
    setBusy(true);
    setProblem(null);
    const reply = await add({
      ...(name.trim() ? { name: name.trim() } : {}),
      ...(at.trim() ? { site: at.trim() } : {}),
    });
    setBusy(false);
    if (!reply.ok) return setProblem(reply.message);
    if (reply.data.added) return onAdded(reply.data.added);
    setUnsure(reply.data.unsure);
  };

  return (
    <form
      className="space-y-2.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy && (name.trim() || site.trim())) void send(site);
      }}
    >
      <div className="grid gap-2 sm:grid-cols-2">
        <label>
          <span className="text-ink-soft mb-1 block text-[0.8125rem]">Nombre</span>
          <input
            value={name}
            maxLength={60}
            autoComplete="off"
            onChange={(event) => {
              setName(event.target.value);
              setUnsure(null);
            }}
            className={FIELD}
          />
        </label>
        <label>
          <span className="text-ink-soft mb-1 block text-[0.8125rem]">
            Dirección de su sitio, si la sabe
          </span>
          <input
            value={site}
            maxLength={300}
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            placeholder="empresa.cl"
            onChange={(event) => setSite(event.target.value)}
            className={FIELD}
          />
        </label>
      </div>
      {unsure ? <SiteOptions unsure={unsure} busy={busy} onPick={(at) => void send(at)} /> : null}
      {problem ? (
        <Notice tone="bad" alert>
          {problem}
        </Notice>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <ActButton type="submit" look="dark" disabled={busy || !(name.trim() || site.trim())}>
          {busy ? "Buscando su sitio…" : "Agregar"}
        </ActButton>
        {onCancel ? <ActButton onClick={onCancel}>Cancelar</ActButton> : null}
      </div>
    </form>
  );
}

function SiteOptions({
  unsure,
  busy,
  onPick,
}: {
  unsure: Unsure;
  busy: boolean;
  onPick: (site: string) => void;
}) {
  if (unsure.options.length === 0) return <p role="status">{unsureText(unsure)}</p>;
  return (
    <div role="group" aria-label={`Sitio de ${unsure.name}`} className="space-y-2">
      <p className="font-medium">¿Cuál es el sitio de {unsure.name}?</p>
      <div className="flex flex-col items-start gap-2">
        {unsure.options.map(({ site, title }) => (
          <ActButton
            key={site}
            disabled={busy}
            onClick={() => onPick(site)}
            className="max-w-full py-2 text-left"
          >
            <span className="min-w-0 break-words">
              <span className="font-medium">{site}</span>{" "}
              <span className="text-ink-soft font-normal">{title}</span>
            </span>
          </ActButton>
        ))}
      </div>
    </div>
  );
}

/** Una empresa que se nombró al pedir algo y cuyo sitio falta elegir. */
export function UnsureSupplier({
  unsure,
  onAdded,
}: {
  unsure: Unsure;
  onAdded: (supplier: Supplier) => void;
}) {
  const [typing, setTyping] = useState(unsure.options.length === 0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const pick = async (site: string): Promise<void> => {
    setBusy(true);
    setProblem(null);
    const reply = await add({ name: unsure.name, site });
    setBusy(false);
    if (!reply.ok) return setProblem(reply.message);
    if (reply.data.added) onAdded(reply.data.added);
  };
  return (
    <section className="bg-sheet shadow-card space-y-2.5 rounded-xl p-3.5">
      <SiteOptions unsure={unsure} busy={busy} onPick={(site) => void pick(site)} />
      {problem ? (
        <Notice tone="bad" alert>
          {problem}
        </Notice>
      ) : null}
      {typing ? (
        <AddSupplier name={unsure.name} onAdded={onAdded} />
      ) : (
        <ActButton look="bare" onClick={() => setTyping(true)}>
          Ninguno de estos
        </ActButton>
      )}
    </section>
  );
}
