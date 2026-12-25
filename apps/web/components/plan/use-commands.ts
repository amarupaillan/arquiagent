"use client";

import type { Command, CommandOption, View } from "@arquiagent/plan-contract";
import type { Doc } from "@arquiagent/plan-core";
import { useCallback, useLayoutEffect, useRef, useState } from "react";

import type { Product } from "../../lib/library/types";
import type { Proposed } from "../../lib/plans/commands";
import { coalesce, continues, type Resolver, runCommands } from "../../lib/plans/run-command";
import type { Order } from "../../lib/plans/state";
import { ask, type Reply } from "./request";

/** Lo que está en pantalla: el plano guardado, lo propuesto encima y de qué órdenes salió. */
export interface Shown {
  base: Doc;
  doc: Doc;
  said: string | null;
  order: Order | null;
}

export interface Question {
  text: string;
  options: CommandOption[];
  ids: string[];
  /** De qué frase o botón salió, para que la respuesta siga siendo parte de lo mismo. */
  said: string;
  correction?: string | undefined;
}

interface Options {
  planId: string;
  seen: string;
  saved: Shown;
  /** Desde dónde se mira al dar la orden: en la maqueta cambia con cada giro. */
  view: () => View;
  resolve: Resolver;
  /** Vuelve a pedir el plano al servidor. */
  refresh: () => void;
}

/** Un producto de la librería que se puso en el plano. */
export interface Placed {
  product: Product;
  /** El centro de la pieza, mm del plano. */
  at: { x: number; y: number };
  /** Id de la pieza nueva. */
  id: string;
}

interface Queued {
  command: Command;
  view: View;
  said: string;
  selected: string[];
  correction?: string | undefined;
  /** Salió de la librería: el servidor busca el producto y calcula sus órdenes de nuevo. */
  placed?: Placed | undefined;
  /** Un gesto del diseñador: se guarda como un cambio aparte. */
  hand?: true | undefined;
}

/** Lo que se le manda al servidor por un cambio. */
function requestOf({ placed, ...change }: Queued): { path: string; body: object } {
  if (!placed) return { path: "cambio", body: change };
  const { product, at, id } = placed;
  const { view, selected } = change;
  return { path: "equipo", body: { product: product.id, at, id, view, selected } };
}

const sameView = (a: View, b: View): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * Cambios hechos con botones y teclado. Cada uno se calcula aquí y se ve en azul al tiro; al servidor
 * va solo la orden, y él la calcula de nuevo. Los toques que llegan mientras se guarda el anterior
 * viajan juntos.
 */
export function useCommands({ planId, seen, saved, view, resolve, refresh }: Options) {
  const [local, setLocal] = useState<{
    shown: Shown;
    seen: string | null;
    /** Ya se aceptó o se deshizo mirando este plano: el próximo que llegue es el que vale. */
    decidedOn?: Shown;
  } | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const queue = useRef<Queued[]>([]);
  const sending = useRef<Promise<boolean> | null>(null);

  // Llegó otro plano del servidor y aquí no se está guardando nada: vale el que llegó.
  const [lastSeen, setLastSeen] = useState(seen);
  if (seen !== lastSeen) {
    setLastSeen(seen);
    if (!saving) setLocal(null);
  }

  if (local?.decidedOn && local.decidedOn !== saved) setLocal(null);

  // Lo calculado aquí manda hasta que llega del servidor el plano con ese mismo cambio.
  const arrived = local !== null && local.seen !== null && local.seen === seen;
  const shown = local && !arrived ? local.shown : saved;
  const newest = useRef({ shown, seen });
  const localSeen = local?.seen ?? null;
  const page = useRef(seen);
  useLayoutEffect(() => {
    page.current = seen;
  }, [seen]);
  useLayoutEffect(() => {
    if (!saving) newest.current = { shown, seen: localSeen ?? seen };
  }, [saving, shown, seen, localSeen]);

  /** true: quedó guardado todo lo que estaba en camino. */
  const flush = useCallback(async (): Promise<boolean> => {
    setSaving(true);
    let current = newest.current.seen;
    const own = new Set([page.current, current]);
    while (queue.current.length > 0) {
      const next = queue.current.shift() as Queued;
      const { path, body } = requestOf(next);
      const reply: Reply<Proposed> = await ask<Proposed>(`/api/planos/${planId}/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, seen: current }),
      });
      if (!reply.ok || reply.data.kind === "question") {
        // Lo azul no quedó guardado: se saca de la pantalla y se dice.
        queue.current = [];
        setLocal(null);
        if (!reply.ok) setProblem(reply.message);
        else if (reply.data.kind === "question") {
          const { text, options } = reply.data;
          setQuestion({
            text,
            options,
            ids: next.selected,
            said: next.said,
            correction: next.correction,
          });
        }
        current = "";
        break;
      }
      current = reply.data.seen;
      own.add(current);
    }
    if (current !== "" && !own.has(page.current)) {
      // Mientras se guardaba llegó algo decidido en otra pantalla: es más nuevo que esto.
      setLocal(null);
    } else if (current !== "") {
      newest.current.seen = current;
      setLocal((before) => before && { ...before, seen: current });
    }
    setSaving(false);
    refresh();
    return current !== "";
  }, [planId, refresh]);

  /** Cómo quedaría con esa orden, tal como la calcularía `propose`. No cambia nada. */
  const work = useCallback(
    (command: Command, hand = false) => {
      const now = newest.current.shown;
      const from = view();
      // "A la derecha" después de girar la maqueta es otro lado: no se junta con lo anterior.
      const earlier =
        !hand &&
        now.order?.source === "button" &&
        sameView(now.order.view, from) &&
        continues(now.order.commands, command)
          ? now.order.commands
          : null;
      const commands = earlier ? coalesce([...earlier, command]) : [command];
      const base = earlier ? now.base : now.doc;
      return { from, earlier, commands, base, ran: runCommands(base, commands, from, resolve) };
    },
    [resolve, view],
  );

  /**
   * Propone una orden. true: quedó en azul; false: hubo una pregunta o no se pudo. `correction`:
   * anotación de la frase de la que salió. `placed`: la orden pone un producto de la librería.
   */
  const propose = useCallback(
    (
      command: Command,
      said: string,
      ids: string[],
      correction?: string,
      placed?: Placed,
      hand?: true,
    ): boolean => {
      setProblem(null);
      setQuestion(null);
      const { from, earlier, commands, base, ran } = work(command, hand);
      if (ran.kind === "question") {
        setQuestion({ text: ran.text, options: ran.options, ids, said, correction });
        return false;
      }
      if (ran.kind === "error") {
        setProblem(ran.message);
        return false;
      }
      if (ran.ops.length === 0 && !earlier) {
        setProblem(ran.said || "Eso ya está así.");
        return false;
      }
      const next: Shown =
        ran.ops.length === 0
          ? { base, doc: base, said: null, order: null }
          : {
              base,
              doc: ran.doc,
              said: ran.said,
              order: { commands, view: from, source: hand ? "hand" : "button" },
            };
      newest.current.shown = next;
      setLocal({ shown: next, seen: null });

      const tail = queue.current.at(-1);
      if (
        !hand &&
        tail &&
        !tail.hand &&
        sameView(tail.view, from) &&
        continues([tail.command], command)
      ) {
        const together = coalesce([tail.command, command]);
        queue.current.splice(-1, 1, ...together.map((item) => ({ ...tail, command: item })));
      } else {
        queue.current.push({ command, view: from, said, selected: ids, correction, placed, hand });
      }
      sending.current ??= flush().finally(() => {
        sending.current = null;
      });
      return true;
    },
    [flush, work],
  );

  /**
   * Espera a que se guarde lo que va en camino y dice qué quedó en pantalla. null: no se pudo
   * guardar, y lo que se iba a decidir ya no está a la vista.
   */
  const settled = useCallback(async (): Promise<string | null> => {
    const saved = (await sending.current) ?? true;
    return saved ? newest.current.seen : null;
  }, []);

  return {
    shown,
    /** Hay algo en azul que todavía no llega del servidor. */
    ahead: shown !== saved,
    saving,
    question,
    problem,
    propose,
    preview: useCallback((command: Command) => work(command).ran, [work]),
    settled,
    dismiss: useCallback(() => setQuestion(null), []),
    clearProblem: useCallback(() => setProblem(null), []),
    /** El servidor guardó como versión lo que estaba en azul: lo que sigue parte de ahí. */
    accepted: useCallback((seen: string) => {
      const { doc } = newest.current.shown;
      const shown: Shown = { base: doc, doc, said: null, order: null };
      newest.current = { shown, seen };
      setLocal({ shown, seen });
    }, []),
    /** Se aceptó, se deshizo o se volvió atrás: lo azul se queda solo hasta que llegue otro plano. */
    decided: useCallback(
      () => setLocal((before) => before && { ...before, decidedOn: saved }),
      [saved],
    ),
  };
}
