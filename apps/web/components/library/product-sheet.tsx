"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import type { ItemFile } from "../../lib/library/intake/keep";
import type { PlanSymbol } from "../../lib/library/symbol";
import { fixedDims, isFixed } from "../../lib/library/tags";
import type { Product, ProductFact } from "../../lib/library/types";
import { MenuIcon } from "../menu/icons";
import { Panel } from "../menu/parts";
import { ask } from "../plan/request";
import { readDims, sameDims, type TypedDims, typedOf } from "./dims";
import { ActButton, DimsFields, FIELD, Notice, Tags } from "./parts";
import {
  factLines,
  FAMILY_NAMES,
  licenseText,
  MOUNT_NAMES,
  originTag,
  partsOf,
  photoPage,
  tagsOf,
} from "./say";
import { SymbolPanel } from "./symbol-panel";
import { ProductThumb } from "./thumb";

export interface PlanLink {
  id: string;
  name: string;
}

interface ProductSheetProps {
  product: Product;
  /** Lo que se trajo a mano para él. */
  files?: readonly ItemFile[];
  /** Su dibujo visto desde arriba. */
  symbol?: PlanSymbol | null;
  canDraw: boolean;
  /** Planos donde se puede poner, primero el último que se cambió. */
  plans: readonly PlanLink[];
  /** Planos donde ya está. */
  usedIn: readonly PlanLink[];
}

/** La ficha de un producto: lo que se sabe de él, de dónde salió, y qué se puede hacer. */
export function ProductSheet({
  product: first,
  files = [],
  symbol = null,
  canDraw,
  plans,
  usedIn,
}: ProductSheetProps) {
  const router = useRouter();
  const [product, setProduct] = useState(first);
  const [name, setName] = useState(first.name);
  const [typed, setTyped] = useState<TypedDims>(typedOf(first.dims));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);

  const path = `/api/libreria/${product.id}`;
  const editable = canDraw && !product.generic && !product.confirmed;
  const own = product.tag === "own" || product.tag === "ai";
  const locked = isFixed(product);
  const measurable = editable && !fixedDims(product);
  const parts = own ? partsOf(product) : [];
  const read = readDims(typed, product.dims);
  const newName = name.trim() !== "" && name.trim() !== product.name ? name.trim() : null;
  const newDims = read.kind === "dims" && !sameDims(read.dims, product.dims) ? read.dims : null;
  const changed = newName !== null || newDims !== null;
  // Borrar las medidas no se puede: se dice, en vez de dejarlas como estaban sin avisar.
  const incomplete = read.kind === "wrong" || (read.kind === "empty" && product.dims !== null);

  const change = async (body: object, said: string): Promise<void> => {
    setBusy(true);
    setProblem(null);
    setDone(null);
    const reply = await ask<{ product: Product }>(path, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    setBusy(false);
    if (!reply.ok) return setProblem(reply.message);
    const { product: next } = reply.data;
    setProduct(next);
    setName(next.name);
    setTyped(typedOf(next.dims));
    setDone(said);
    router.refresh();
  };
  const remove = async (): Promise<void> => {
    setBusy(true);
    setProblem(null);
    const reply = await ask(path, { method: "DELETE" });
    if (reply.ok) {
      router.push("/libreria");
      router.refresh();
      return;
    }
    setBusy(false);
    setRemoving(false);
    setProblem(reply.message);
  };

  // Lo que se ve en la maqueta puede ser una conversión: se baja lo que publicó el fabricante.
  const file = product.model3d?.ready ? product.model3d.original : product.model3d;
  const facts: Array<[string, string]> = [
    ["Tipo", product.category],
    ["Familia", FAMILY_NAMES[product.family]],
    ...(product.brand ? [["Marca", product.brand] as [string, string]] : []),
    ...(product.model ? [["Modelo", product.model] as [string, string]] : []),
    ...(product.mount ? [["Va", MOUNT_NAMES[product.mount]] as [string, string]] : []),
    [
      "En la maqueta",
      product.model3d === null
        ? own
          ? "Se dibuja con sus partes y sus medidas"
          : "Forma genérica, con sus medidas"
        : product.model3d.partial
          ? "3D de la marca. Al convertirlo se perdieron algunas partes; el original está completo"
          : product.model3d.ready
            ? "Con su modelo 3D"
            : `Forma genérica. Hay un archivo ${product.model3d.format.toUpperCase()} guardado`,
    ],
  ];
  const license = files.some(({ permission }) => permission !== null)
    ? "Del fabricante, con permiso anotado"
    : licenseText(product.license);
  const photo = photoPage(product);

  return (
    <div className="grid items-start gap-3.5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      <div className="grid min-w-0 gap-3.5">
        <section className="bg-sheet shadow-card rounded-xl p-3">
          <ProductThumb
            product={product}
            className="aspect-[4/3] max-h-[26rem] w-full rounded-lg"
          />
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <Tags tags={[originTag(product), ...tagsOf(product)]} />
            {file ? (
              <a
                href={file.url}
                className="min-h-11 content-center font-medium underline underline-offset-4"
              >
                Bajar el archivo {file.format.toUpperCase()}
              </a>
            ) : null}
          </div>
          {!product.photo ? (
            <p className="text-ink-soft mt-2 text-sm">
              {product.generic ? "Dibujo de muestra." : "Sin foto: este es el dibujo de su tipo."}
              {photo ? (
                <>
                  {" "}
                  <a
                    href={photo.href}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="font-medium underline underline-offset-4"
                  >
                    Ver su foto en {photo.site}
                  </a>
                </>
              ) : null}
            </p>
          ) : null}
        </section>
        <Panel title="Ficha">
          <dl>
            {facts.map(([label, value]) => (
              <div
                key={label}
                className="border-line/70 grid grid-cols-[8rem_minmax(0,1fr)] gap-3 border-t px-3.5 py-2.5"
              >
                <dt className="text-ink-soft">{label}</dt>
                <dd className="break-words first-letter:uppercase">{value}</dd>
              </div>
            ))}
          </dl>
          {product.source || license ? (
            <div className="border-line/70 space-y-1 border-t px-3.5 py-3 text-sm">
              {product.source ? (
                <p>
                  De{" "}
                  <a
                    href={product.source.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="font-medium underline underline-offset-4"
                  >
                    {product.source.site}
                  </a>
                </p>
              ) : null}
              {license ? (
                <p className="text-ink-soft">
                  Foto y 3D: {license}
                  {product.attribution ? ` · Autor: ${product.attribution}` : ""}
                </p>
              ) : null}
            </div>
          ) : null}
        </Panel>
        <SymbolPanel
          product={product.id}
          dims={product.dims}
          drawings={files.filter(({ flat }) => flat)}
          symbol={symbol}
          canChoose={canDraw}
        />
        <Files product={product.id} files={files} />
        {product.facts?.length ? <Facts facts={product.facts} /> : null}
        {own ? (
          <Panel title="Partes">
            {parts.length > 0 ? (
              <ul>
                {parts.map((text) => (
                  <li
                    key={text}
                    className="border-line/70 border-t px-3.5 py-2.5 break-words first-letter:uppercase"
                  >
                    {text}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-ink-soft px-3.5 pb-4">Las normales de su tipo.</p>
            )}
          </Panel>
        ) : null}
      </div>

      <div className="grid min-w-0 gap-3.5">
        <section className="bg-sheet shadow-card space-y-3 rounded-xl p-3.5">
          <h2 className="text-base font-semibold tracking-tight">Medidas</h2>
          {product.generic ? (
            <Notice>
              Son medidas de muestra, no de un producto de verdad. En el plano puede cambiarlas.
            </Notice>
          ) : locked && product.dims !== null ? (
            <Notice tone={product.confirmed ? "good" : "plain"}>
              {product.brand
                ? "Es un producto de marca: ni sus medidas ni sus partes se modifican."
                : "No se sabe si es de una marca. Mientras tanto no se modifica."}
              {product.dimsFromModel ? " Las medidas salieron de su archivo 3D." : ""}
              {product.confirmed ? "" : " Compárelas con la ficha del fabricante y confírmelas."}
            </Notice>
          ) : own ? (
            <Notice tone={product.confirmed ? "good" : "plain"}>
              Para cambiarle las medidas o las partes, póngalo en un plano y cámbielo ahí. Queda en
              la librería como uno nuevo, y este no cambia.
            </Notice>
          ) : product.confirmed ? (
            <Notice tone="good">
              Medidas confirmadas: ya no se cambian aquí. En el plano sí puede ajustar cada pieza.
            </Notice>
          ) : product.dims === null ? (
            <Notice tone="doubt">
              {editable
                ? "La página no trae las medidas. Escríbalas para poder ponerlo en un plano."
                : "Todavía no se saben sus medidas, y sin ellas no se puede poner en un plano."}
            </Notice>
          ) : (
            <Notice tone="doubt">
              Por confirmar.{product.dimsFromModel ? " Salieron de su archivo 3D." : ""} Compárelas
              con la ficha del fabricante.
            </Notice>
          )}
          {editable && !locked ? (
            <label className="block">
              <span className="text-ink-soft mb-1 block text-sm">Nombre</span>
              <input
                value={name}
                maxLength={120}
                autoComplete="off"
                disabled={busy}
                onChange={(event) => setName(event.target.value)}
                className={FIELD}
              />
            </label>
          ) : null}
          <DimsFields
            typed={typed}
            read={read}
            disabled={!measurable || busy}
            onChange={(next) => {
              setTyped(next);
              setDone(null);
            }}
          />
          {editable ? (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                {changed || incomplete ? (
                  <ActButton
                    look="dark"
                    disabled={busy || !changed || incomplete}
                    onClick={() =>
                      void change(
                        {
                          ...(newName ? { name: newName } : {}),
                          ...(newDims ? { dims: newDims } : {}),
                        },
                        "Quedó guardado.",
                      )
                    }
                  >
                    Guardar los cambios
                  </ActButton>
                ) : null}
                {product.dims !== null && !changed && !incomplete ? (
                  <ActButton
                    look="dark"
                    disabled={busy}
                    onClick={() => void change({ confirmed: true }, "Quedó confirmado.")}
                  >
                    Confirmar medidas
                  </ActButton>
                ) : null}
              </div>
              {product.dims !== null && !changed ? (
                <p className="text-ink-soft text-sm">
                  Una vez confirmado, no se cambia ni se quita de la librería.
                </p>
              ) : null}
            </div>
          ) : null}
          {problem ? (
            <Notice tone="bad" alert>
              {problem}
            </Notice>
          ) : null}
          {done ? <p role="status">{done}</p> : null}
        </section>

        {canDraw ? (
          <Panel title="Poner en un plano">
            {product.dims === null ? (
              <p className="text-ink-soft px-3.5 pb-4">Primero hay que saber sus medidas.</p>
            ) : plans.length === 0 ? (
              <p className="text-ink-soft px-3.5 pb-4">Todavía no hay planos dibujados.</p>
            ) : (
              <PlanLinks
                plans={plans}
                hrefOf={(id) => `/planos/${id}?equipo=${encodeURIComponent(product.id)}`}
              />
            )}
          </Panel>
        ) : null}

        {product.generic ? null : (
          <Panel title="Dónde se usa">
            {usedIn.length === 0 ? (
              <p className="text-ink-soft px-3.5 pb-4">En ningún plano todavía.</p>
            ) : (
              <PlanLinks plans={usedIn} hrefOf={(id) => `/planos/${id}`} />
            )}
          </Panel>
        )}

        {editable ? (
          <div className="px-1">
            {removing ? (
              <div className="bg-sheet shadow-card space-y-3 rounded-xl p-3.5">
                <p>
                  ¿Quitar «{product.name}» de la librería? Lo que ya está en un plano no cambia.
                </p>
                <div className="flex flex-wrap gap-2">
                  <ActButton look="red" icon="trash" disabled={busy} onClick={() => void remove()}>
                    Sí, quitarlo
                  </ActButton>
                  <ActButton disabled={busy} onClick={() => setRemoving(false)}>
                    Dejarlo
                  </ActButton>
                </div>
              </div>
            ) : (
              <ActButton look="red" icon="trash" onClick={() => setRemoving(true)}>
                Quitar de la librería
              </ActButton>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}

const FILE_NAMES: Record<ItemFile["kind"], string> = {
  model: "3D",
  datasheet: "Ficha",
  photo: "Foto",
};
/** Las fotos, fichas y 3D que se trajeron a mano, tal como llegaron. */
function Files({ product, files }: { product: string; files: readonly ItemFile[] }) {
  if (files.length === 0) return null;
  const url = (id: string): string => `/api/libreria/${product}/archivos/${id}`;
  const photos = files.filter(({ kind }) => kind === "photo");
  const others = files.filter(({ kind }) => kind !== "photo");
  const permissions = [...new Set(files.flatMap(({ permission }) => permission ?? []))];
  return (
    <Panel title="Archivos">
      <div className="space-y-3 px-3.5 pb-3.5">
        {photos.length > 0 ? (
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {photos.map(({ id, file }, i) => (
              <li key={id}>
                <a href={url(id)} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element -- pide la sesión */}
                  <img
                    src={url(id)}
                    alt={file || `Foto ${i + 1}`}
                    loading="lazy"
                    className="bg-paper-deep aspect-square w-full rounded-lg object-contain"
                  />
                </a>
              </li>
            ))}
          </ul>
        ) : null}
        {others.length > 0 ? (
          <ul>
            {others.map(({ id, kind, format, file, flat }) => (
              <li key={id}>
                <a
                  href={url(id)}
                  className="inline-flex min-h-11 items-center gap-2 underline underline-offset-4"
                >
                  <span className="break-all">
                    {flat ? "Dibujo" : FILE_NAMES[kind]}: {file || format.toUpperCase()}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        ) : null}
        {permissions.map((said) => (
          <p key={said} className="text-ink-soft text-sm">
            Permiso: {said}
          </p>
        ))}
      </div>
    </Panel>
  );
}

/** Lo que hay que llevarle al equipo, y cuánto pesa. */
function Facts({ facts }: { facts: readonly ProductFact[] }) {
  const notes = facts.filter(({ type }) => type === "note");
  return (
    <Panel title="Conexiones, consumo y peso">
      <dl>
        {factLines(facts).map(([label, value]) => (
          <div
            key={label}
            className="border-line/70 grid grid-cols-[8rem_minmax(0,1fr)] gap-3 border-t px-3.5 py-2.5"
          >
            <dt className="text-ink-soft">{label}</dt>
            <dd className={`break-words ${value === "Sin dato" ? "text-ink-soft" : ""}`}>
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {notes.map(({ spec }) => (
        <p key={spec} className="text-ink-soft border-line/70 border-t px-3.5 py-3 text-sm">
          {spec}
        </p>
      ))}
    </Panel>
  );
}

function PlanLinks({
  plans,
  hrefOf,
}: {
  plans: readonly PlanLink[];
  hrefOf: (id: string) => string;
}) {
  return (
    <ul className="max-h-72 overflow-y-auto">
      {plans.map(({ id, name }) => (
        <li key={id} className="border-line/70 border-t">
          <Link
            href={hrefOf(id)}
            className="hover:bg-paper flex min-h-11 items-center gap-3 px-3.5 py-2"
          >
            <span className="min-w-0 flex-1 truncate">{name}</span>
            <MenuIcon name="chevron" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
