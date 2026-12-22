"use client";

import type { Command } from "@arquiagent/plan-contract";
import type { Doc } from "@arquiagent/plan-core";
import { useCallback, useEffect, useRef, useState } from "react";

import { placeProduct, whyNot } from "../../../lib/library/place";
import type { Product } from "../../../lib/library/types";
import type { Ran } from "../../../lib/plans/run-command";
import type { Point } from "../geometry";

/** Cómo quedaría donde está el dedo. */
export interface Ghost {
  id: string;
  doc: Doc;
  /** Ahí no cabe, y por qué. */
  problem: string | null;
}

/** Un producto de la librería que se va a dejar en el plano. */
export interface Dropped {
  product: Product;
  at: Point;
  id: string;
  command: Command;
}

interface Options {
  doc: Doc;
  /** false: se está guardando, se mira otra versión o no hay dónde ponerlo. */
  free: boolean;
  preview: (command: Command) => Ran;
  /** true: quedó propuesto. */
  run: (dropped: Dropped) => boolean;
}

/** `crypto.randomUUID` no existe en el iPad cuando la dirección no es https. */
const newId = (): string =>
  `e-${Array.from(crypto.getRandomValues(new Uint8Array(4)), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;

/**
 * Poner un producto en el plano o en la maqueta: se arrastra desde la lista, o se elige y se toca dónde
 * va. Mientras tanto se ve su sombra, calculada con las mismas reglas del servidor.
 */
export function usePlacing({ doc, free, preview, run }: Options) {
  const [product, setProduct] = useState<Product | null>(null);
  /** Va en la mano desde la lista: al soltarlo afuera se cancela entero. */
  const [dragging, setDragging] = useState(false);
  const [ghost, setGhost] = useState<Ghost | null>(null);
  const id = useRef("");
  const frame = useRef(0);
  const at = useRef<Point | null>(null);

  const commandAt = (item: Product, point: Point): Command | null =>
    placeProduct(doc, item, { id: id.current, at: point })?.[0] ?? null;

  const noFrame = (): void => {
    if (frame.current !== 0) cancelAnimationFrame(frame.current);
    frame.current = 0;
  };
  const clearGhost = useCallback((): void => {
    noFrame();
    at.current = null;
    setGhost(null);
  }, []);
  const stop = useCallback((): void => {
    clearGhost();
    setProduct(null);
    setDragging(false);
  }, [clearGhost]);
  useEffect(() => noFrame, []);

  /** Lo que se calcula por cuadro usa siempre el plano de ahora. */
  const draw = useRef<(item: Product) => void>(() => undefined);
  useEffect(() => {
    draw.current = (item) => {
      frame.current = 0;
      if (at.current === null) return;
      const command = commandAt(item, at.current);
      const ran = command && preview(command);
      setGhost((last) =>
        ran?.kind === "ops"
          ? { id: id.current, doc: ran.doc, problem: null }
          : // Donde no cabe se sigue viendo el último lugar en que sí.
            last && { ...last, problem: ran?.kind === "error" ? ran.message : "Ahí no cabe." },
      );
    };
  });

  const start = (item: Product, byHand = false): boolean => {
    if (!free || whyNot(item) !== null) return false;
    clearGhost();
    id.current = newId();
    setProduct(item);
    setDragging(byHand);
    return true;
  };
  /** null: la mano está fuera del plano. */
  const see = (item: Product, point: Point | null): void => {
    if (point === null) return clearGhost();
    at.current = point;
    if (frame.current === 0) frame.current = requestAnimationFrame(() => draw.current(item));
  };
  /** Lo deja ahí. Si no cabe, se dice por qué y sigue elegido, salvo que viniera en la mano. */
  const drop = (item: Product, point: Point | null, byHand = false): void => {
    clearGhost();
    const command = point && free ? commandAt(item, point) : null;
    const done =
      point !== null &&
      command !== null &&
      run({ product: item, at: point, id: id.current, command });
    if (done || byHand) stop();
  };

  return {
    /** Lo que se está poniendo. null: nada, o ahora no se puede. */
    product: free ? product : null,
    dragging,
    ghost: free ? ghost : null,
    start,
    see,
    drop,
    clearGhost,
    stop,
  };
}
export type Placer = ReturnType<typeof usePlacing>;
