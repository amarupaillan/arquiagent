"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";

import { matches } from "../../lib/library/kinds";
import { whyNot } from "../../lib/library/place";
import type { Product } from "../../lib/library/types";
import { MenuIcon } from "../menu/icons";
import type { Point } from "../plan/geometry";
import { track } from "../plan/move/track";
import { ask } from "../plan/request";
import { productPath } from "./library-view";
import { ActButton, buttonLook, FIELD } from "./parts";
import { dimsText, makerOf } from "./say";
import { drawingOf, ProductThumb } from "./thumb";

interface LibraryPanelProps {
  planId: string;
  /** Lo que se está poniendo ahora. */
  placing: string | null;
  /** Viene en la mano: en el teléfono el panel se aparta para ver el plano. */
  dragging: boolean;
  disabled: boolean;
  /** Lo eligió con un toque o con el teclado: falta decir dónde va. */
  onPick: (product: Product) => void;
  /** Empezó a arrastrarlo. false: ahora no se puede. */
  onTake: (product: Product) => boolean;
  onMove: (product: Product, at: Point) => void;
  onDrop: (product: Product, at: Point) => void;
  onCancel: () => void;
  onClose: () => void;
}

type Loaded =
  | { kind: "loading" }
  | { kind: "failed"; message: string }
  | { kind: "ready"; products: Product[] };

/** La librería al lado del plano: buscar, y arrastrar o tocar para poner. */
export function LibraryPanel(props: LibraryPanelProps) {
  const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [text, setText] = useState("");
  const fieldId = useId();

  useEffect(() => {
    let gone = false;
    void ask<{ products: Product[] }>("/api/libreria").then((reply) => {
      if (gone) return;
      setLoaded(
        reply.ok
          ? { kind: "ready", products: reply.data.products }
          : { kind: "failed", message: reply.message },
      );
    });
    return () => {
      gone = true;
    };
  }, [attempt]);

  const shown =
    loaded.kind === "ready" ? loaded.products.filter((item) => matches(item, text)) : [];
  const query = text.trim();
  const search = `/libreria/buscar?plano=${props.planId}${query === "" ? "" : `&q=${encodeURIComponent(query)}`}`;

  return (
    <aside
      aria-label="Equipos de la librería"
      className={`glass z-20 mt-2 ml-2 flex w-64 shrink-0 flex-col rounded-xl max-sm:absolute max-sm:inset-y-0 max-sm:left-[var(--rail,0px)] max-sm:w-[min(19rem,78%)] max-sm:bg-white/94! ${
        props.dragging ? "max-sm:opacity-0" : ""
      }`}
    >
      {/* Lo de adentro no le da alto a la mesa: la lista se recorre. */}
      <div className="relative min-h-0 flex-1">
        <div className="absolute inset-0 flex flex-col gap-2 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="pl-1 font-semibold">Equipos</h2>
            <button
              type="button"
              aria-label="Cerrar los equipos"
              onClick={props.onClose}
              className="text-ink-soft hover:bg-ink/6 hover:text-ink grid size-11 place-items-center rounded-lg"
            >
              <MenuIcon name="close" />
            </button>
          </div>
          <label htmlFor={fieldId} className="sr-only">
            Buscar en la librería
          </label>
          <input
            id={fieldId}
            type="search"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Buscar en la librería"
            autoComplete="off"
            enterKeyHint="search"
            className={`${FIELD} shrink-0`}
          />
          <p className="text-ink-soft px-1 text-sm leading-snug">
            Arrástrelo al dibujo, o tóquelo y después toque dónde va.
          </p>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {loaded.kind === "loading" ? (
              <p role="status" className="text-ink-soft p-1">
                Abriendo la librería…
              </p>
            ) : loaded.kind === "failed" ? (
              <div role="alert" className="space-y-2 p-1">
                <p>{loaded.message}</p>
                <ActButton
                  onClick={() => {
                    setLoaded({ kind: "loading" });
                    setAttempt((count) => count + 1);
                  }}
                >
                  Probar otra vez
                </ActButton>
              </div>
            ) : shown.length === 0 ? (
              <p className="p-1">
                {query === "" ? "La librería está vacía." : `«${query}» no está en la librería.`}
              </p>
            ) : (
              <ul className="space-y-1">
                {shown.map((product) => (
                  <li key={product.id}>
                    <Item product={product} {...props} />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <Link href={search} className={`${buttonLook("light")} hover:bg-paper-deep shrink-0`}>
            <MenuIcon name="search" />
            <span className="truncate">{query === "" ? "Buscar otro" : `Buscar «${query}»`}</span>
          </Link>
        </div>
      </div>
    </aside>
  );
}

function Item({
  product,
  placing,
  disabled,
  onPick,
  onTake,
  onMove,
  onDrop,
  onCancel,
}: LibraryPanelProps & { product: Product }) {
  /** Ya se atendió con la mano: el clic que mande después el navegador no es otro toque. */
  const handled = useRef(false);
  const problem = whyNot(product);
  const press = useCallback(
    (event: React.PointerEvent): void => {
      handled.current = false;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      let at: Point | null = null;
      let taken = false;
      track(event.nativeEvent, {
        onStart: () => {
          handled.current = true;
          taken = onTake(product);
        },
        onMove: (next) => {
          at = next;
          if (taken) onMove(product, next);
        },
        onDrop: () => {
          if (taken && at) onDrop(product, at);
        },
        onCancel: () => {
          if (taken) onCancel();
        },
        // Con el lápiz el iPad no manda el clic: el toque se atiende aquí.
        onTap: () => {
          handled.current = true;
          onPick(product);
        },
      });
    },
    [product, onPick, onTake, onMove, onDrop, onCancel],
  );

  const face = (
    <>
      <ProductThumb product={product} caption={false} className="h-12 w-14 shrink-0 rounded-md" />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-[0.9375rem] leading-tight font-medium">
          {product.name}
        </span>
        <span className="text-ink-soft block truncate text-[0.8125rem] tabular-nums">
          {problem?.code === "TOO_BIG"
            ? "Muy grande para el plano"
            : problem
              ? "Sin medidas: póngalas aquí"
              : dimsText(product.dims)}
        </span>
        {product.generic ? (
          <span className="text-ink-soft block text-[0.8125rem]">Medidas supuestas</span>
        ) : product.photo ? null : (
          <span className="text-ink-soft block text-[0.8125rem]">
            {drawingOf(product) ? "Dibujo, sin foto" : "Sin foto"}
          </span>
        )}
        {product.generic ? null : (
          <span className="text-ink-soft block truncate text-[0.8125rem]">{makerOf(product)}</span>
        )}
      </span>
    </>
  );
  const look = "flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left";
  // Sin medidas no hay qué dibujar: lleva a su ficha, donde se escriben.
  if (problem) {
    return (
      <Link href={productPath(product.id)} className={`${look} hover:bg-ink/6 opacity-70`}>
        {face}
      </Link>
    );
  }
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={placing === product.id}
      // Hacia los lados se arrastra; hacia arriba y abajo se recorre la lista.
      className={`${look} cursor-grab touch-pan-y select-none disabled:opacity-45 ${
        placing === product.id ? "bg-pencil-soft" : "enabled:hover:bg-ink/6"
      }`}
      onPointerDown={press}
      onClick={(event) => {
        // El teclado y los lectores de pantalla llegan solo por aquí.
        if (event.detail === 0 || !handled.current) onPick(product);
      }}
    >
      {face}
    </button>
  );
}
