"use client";

import Link from "next/link";
import { useDeferredValue, useId, useState } from "react";

import { matches } from "../../lib/library/kinds";
import { standingOf } from "../../lib/library/tags";
import { FAMILIES, type Product, STANDINGS } from "../../lib/library/types";
import { MenuIcon } from "../menu/icons";
import { buttonLook, FIELD, Tags } from "./parts";
import {
  dimsText,
  FAMILY_NAMES,
  inFilter,
  type LibraryFilter,
  makerOf,
  type OriginFilter,
  originTag,
  STANDING_NAMES,
  productPath,
  tagsOf,
} from "./say";
import { ProductThumb } from "./thumb";

const FILTERS: ReadonlyArray<[LibraryFilter, string]> = [
  ["all", "Todo"],
  ...FAMILIES.map((family) => [family, FAMILY_NAMES[family]] as const).map(
    ([family, name]): [LibraryFilter, string] => [family, name],
  ),
  ["unconfirmed", "Por confirmar"],
];

export const searchPath = (text: string): string =>
  `/libreria/buscar?q=${encodeURIComponent(text.trim())}`;

/** Lo guardado y las piezas genéricas. Filtra lo que ya está cargado, sin pedir nada al servidor. */
export function LibraryView({ products, canDraw }: { products: Product[]; canDraw: boolean }) {
  const [text, setText] = useState("");
  const [filter, setFilter] = useState<LibraryFilter>("all");
  const [origin, setOrigin] = useState<OriginFilter>("all");
  const wanted = useDeferredValue(text);
  const fieldId = useId();
  const originId = useId();
  const shown = products.filter(
    (item) =>
      inFilter(item, filter) &&
      (origin === "all" || standingOf(item) === origin) &&
      matches(item, wanted),
  );
  const narrowed = wanted.trim() !== "" || filter !== "all" || origin !== "all";

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <label htmlFor={fieldId} className="sr-only">
            Buscar en la librería
          </label>
          <span className="text-ink-soft pointer-events-none absolute top-1/2 left-3 -translate-y-1/2">
            <MenuIcon name="search" />
          </span>
          <input
            id={fieldId}
            type="search"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Buscar en la librería"
            autoComplete="off"
            enterKeyHint="search"
            className={`${FIELD} pl-9.5`}
          />
        </div>
        <div role="group" aria-label="Qué mostrar" className="flex flex-wrap gap-1.5">
          {FILTERS.map(([value, name]) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
              className={`min-h-11 rounded-lg border px-3 font-medium ${
                filter === value
                  ? "bg-ink border-ink text-white"
                  : "bg-sheet border-line hover:bg-paper-deep"
              }`}
            >
              {name}
            </button>
          ))}
        </div>
        <label htmlFor={originId} className="sr-only">
          Si se puede editar
        </label>
        <select
          id={originId}
          value={origin}
          onChange={(event) =>
            setOrigin(STANDINGS.find((item) => item === event.target.value) ?? "all")
          }
          className={`${FIELD} sm:w-56`}
        >
          <option value="all">Editables y no editables</option>
          {STANDINGS.map((standing) => (
            <option key={standing} value={standing}>
              {STANDING_NAMES[standing]}
            </option>
          ))}
        </select>
      </div>
      <p className={narrowed ? "text-ink-soft" : "sr-only"} aria-live="polite">
        {narrowed ? `${shown.length} de ${products.length}` : ""}
      </p>
      {shown.length > 0 ? (
        <ul className="grid grid-cols-1 gap-3 min-[460px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {shown.map((product) => (
            <li key={product.id}>
              <ProductCard product={product} />
            </li>
          ))}
        </ul>
      ) : (
        <div className="bg-sheet shadow-card flex flex-col items-start gap-3 rounded-xl p-6">
          <h2 className="text-[1.0625rem] font-semibold">
            {wanted.trim() === ""
              ? "Aquí todavía no hay nada"
              : `«${wanted.trim()}» no está en la librería`}
          </h2>
          <p>
            {canDraw
              ? "Puedo buscarlo en internet y usted elige cuál guardar."
              : "Quien dibuja los planos puede buscarlo y guardarlo."}
          </p>
          <div className="flex flex-wrap gap-2">
            {canDraw ? (
              <Link href={searchPath(wanted)} className={buttonLook("dark")}>
                <MenuIcon name="search" />
                {wanted.trim() === "" ? "Buscar un equipo" : `Buscar «${wanted.trim()}»`}
              </Link>
            ) : null}
            {narrowed ? (
              <button
                type="button"
                className={buttonLook("light")}
                onClick={() => {
                  setText("");
                  setFilter("all");
                  setOrigin("all");
                }}
              >
                Ver todo
              </button>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

export function ProductCard({ product }: { product: Product }) {
  return (
    <Link
      href={productPath(product.id)}
      className="bg-sheet shadow-card hover:shadow-lift flex h-full flex-col gap-2 rounded-xl p-2.5 transition-shadow"
    >
      <ProductThumb product={product} className="aspect-[16/10] rounded-lg" />
      <span className="flex flex-1 flex-col gap-0.5 px-0.5">
        <span className="line-clamp-2 leading-snug font-medium">{product.name}</span>
        <span className="text-ink-soft truncate text-[0.8125rem]">{makerOf(product)}</span>
        <span className="text-ink-soft text-[0.8125rem] tabular-nums">
          {dimsText(product.dims)}
        </span>
      </span>
      <span className="px-0.5 pb-0.5">
        <Tags tags={[originTag(product), ...tagsOf(product)]} />
      </span>
    </Link>
  );
}
