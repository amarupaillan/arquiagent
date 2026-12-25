"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { type Changes, NO_CHANGES } from "../../../lib/imports/changes";
import { type Reading, type ReadRequest, WHOLE } from "../../../lib/imports/contract";
import { NOT_YET, type Progress, progressed } from "../../../lib/imports/progress";
import { readPlan } from "./read-plan";

export interface Shown {
  /** Con qué se leyó: crear el plano manda lo mismo. */
  request: ReadRequest;
  reading: Reading;
}

export interface ImportState {
  shown: Shown | null;
  /** Se está leyendo. Lo anterior sigue a la vista. */
  reading: boolean;
  /** Lo que ya se sabe de lo que se está leyendo. */
  progress: Progress;
  /** Va a demorar más de lo normal. */
  slow: boolean;
  problem: string | null;
  changes: Changes;
  change: (next: Changes) => void;
  /** Corrige lo que haya al llegar una respuesta que demoró. No hace nada si ya se leyó otra cosa. */
  revise: (of: Reading, edit: (now: Changes) => Changes) => void;
  /** null: no hay nada que deshacer. */
  undo: (() => void) | null;
  /** Lee de nuevo cambiando algo del pedido. */
  read: (request: Partial<ReadRequest>) => void;
  retry: () => void;
}

const SLOW_MS = 12_000;

export function formFor(file: File, request: ReadRequest): FormData {
  const form = new FormData();
  form.set("file", file, file.name);
  form.set("request", JSON.stringify(request));
  return form;
}

/**
 * Lee el archivo y guarda lo que la persona corrige. Vale siempre el último pedido: si llega una
 * respuesta de uno anterior, se descarta.
 */
export function useImport(file: File): ImportState {
  const [shown, setShown] = useState<Shown | null>(null);
  const [reading, setReading] = useState(true);
  const [slow, setSlow] = useState(false);
  const [progress, setProgress] = useState<Progress>(NOT_YET);
  const [problem, setProblem] = useState<string | null>(null);
  const [history, setHistory] = useState<Changes[]>([NO_CHANGES]);
  const running = useRef<AbortController | null>(null);
  const asked = useRef<ReadRequest>(WHOLE);
  const current = useRef<Reading | null>(null);

  const start = useCallback(
    async (request: ReadRequest): Promise<void> => {
      running.current?.abort();
      const mine = new AbortController();
      running.current = mine;
      asked.current = request;
      setReading(true);
      setSlow(false);
      setProblem(null);
      setProgress(NOT_YET);
      const timer = setTimeout(() => {
        if (running.current === mine) setSlow(true);
      }, SLOW_MS);
      const reply = await readPlan(formFor(file, request), mine.signal, (event) => {
        if (running.current === mine) setProgress((now) => progressed(now, event));
      });
      clearTimeout(timer);
      if (running.current !== mine) return;
      setReading(false);
      if (!reply.ok) {
        setProblem(reply.message);
        return;
      }
      current.current = reply.data;
      setShown({ request, reading: reply.data });
      // Los nombres de las piezas pueden ser otros: las correcciones de antes ya no les calzan.
      setHistory([NO_CHANGES]);
    },
    [file],
  );

  useEffect(() => {
    // Lo que se pide parte al montar; el estado de "leyendo" ya nace puesto.
    const timer = setTimeout(() => void start(WHOLE), 0);
    return () => {
      clearTimeout(timer);
      running.current?.abort();
      running.current = null;
    };
  }, [start]);

  return {
    shown,
    reading,
    progress,
    slow,
    problem,
    changes: history.at(-1) ?? NO_CHANGES,
    change: (next) => setHistory((before) => [...before, next]),
    revise: (of, edit) => {
      if (current.current !== of) return;
      setHistory((before) => [...before, edit(before.at(-1) ?? NO_CHANGES)]);
    },
    undo: history.length > 1 ? () => setHistory((before) => before.slice(0, -1)) : null,
    read: (request) =>
      void start({
        ...(shown?.request ?? asked.current),
        // La página que eligió el lector queda dicha: con otra escala u otra zona, sigue siendo esa.
        page: shown?.reading.page ?? asked.current.page,
        ...request,
      }),
    retry: () => void start(asked.current),
  };
}
