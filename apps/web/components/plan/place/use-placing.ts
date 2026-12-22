"use client";

import type { Command } from "@arquiagent/plan-contract";
import type { Doc } from "@arquiagent/plan-core";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { placeProduct, whyNot } from "../../../lib/library/place";
import type { Product } from "../../../lib/library/types";
import type { Ran } from "../../../lib/plans/run-command";
import type { Point } from "../geometry";

/** Cómo quedaría donde está el dedo. */
export interface Ghost {
  id: string;
  /** El plano con la pieza puesta. null: ahí no cabe. */
  doc: Doc | null;
  /** Por qué no cabe. */
  problem: string | null;
  /** Lo que ocuparía donde está el dedo, mm: es lo que se muestra cuando no cabe. */
  outline: Point[];
}

const outlineOf = ({ dims }: Product, { x, y }: Point): Point[] => {
  const [w, d] = [(dims?.w ?? 0) / 2, (dims?.d ?? 0) / 2];
  return [
    { x: x - w, y: y - d },
    { x: x + w, y: y - d },
    { x: x + w, y: y + d },
    { x: x - w, y: y + d },
  ];
};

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

  /** Un arrastre empieza con un dibujo de la pantalla y termina con otro: vale siempre lo de ahora. */
  const latest = useRef({ doc, free, preview, run });
  useLayoutEffect(() => {
    latest.current = { doc, free, preview, run };
  });
  const commandAt = (item: Product, point: Point): Command | null =>
    placeProduct(latest.current.doc, item, { id: id.current, at: point })?.[0] ?? null;
  const trial = (item: Product, point: Point): Ran | null => {
    const command = commandAt(item, point);
    return command && latest.current.preview(command);
  };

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

  const draw = (item: Product): void => {
    frame.current = 0;
    const point = at.current;
    if (point === null) return;
    const ran = trial(item, point);
    const outline = outlineOf(item, point);
    setGhost(
      ran?.kind === "ops"
        ? { id: id.current, doc: ran.doc, problem: null, outline }
        : {
            id: id.current,
            doc: null,
            problem: ran?.kind === "error" ? ran.message : "Ahí no cabe.",
            outline,
          },
    );
  };

  const start = (item: Product, byHand = false): boolean => {
    if (!latest.current.free || whyNot(item) !== null) return false;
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
    if (frame.current === 0) frame.current = requestAnimationFrame(() => draw(item));
  };
  /** Lo deja ahí. Si no cabe, se dice por qué y sigue elegido, salvo que viniera en la mano. */
  const drop = (item: Product, point: Point | null, byHand = false): void => {
    clearGhost();
    const command = point && latest.current.free ? commandAt(item, point) : null;
    const done =
      point !== null &&
      command !== null &&
      latest.current.run({ product: item, at: point, id: id.current, command });
    if (done || byHand) stop();
  };

  /** Lo pone en el primero de estos lugares donde quepa. Si no hay, dice por qué no en el primero. */
  const dropFirst = (item: Product, points: readonly Point[]): void =>
    drop(item, points.find((point) => trial(item, point)?.kind === "ops") ?? points[0] ?? null);

  return {
    /** Lo que se está poniendo. null: nada, o ahora no se puede. */
    product: free ? product : null,
    dragging,
    ghost: free ? ghost : null,
    start,
    see,
    drop,
    dropFirst,
    clearGhost,
    stop,
  };
}
export type Placer = ReturnType<typeof usePlacing>;
