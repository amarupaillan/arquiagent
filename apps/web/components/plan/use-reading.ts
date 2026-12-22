"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { JobView } from "../../lib/plans/jobs";
import { ask } from "./request";

const BUSY_POLL_MS = 1500;
const IDLE_POLL_MS = 15_000;

/**
 * La lectura corre en el servidor: aquí solo se pregunta cómo va, y se vuelve a pedir el plano cuando
 * algo cambió, también si lo cambió otra persona u otra pestaña.
 */
export function useReading(
  planId: string,
  start: { marker: string; job: JobView | null },
  busy: (job: JobView | null) => boolean,
  refresh: () => void,
): { job: JobView | null; check: () => Promise<void> } {
  const [job, setJob] = useState<JobView | null>(start.job);
  const marker = useRef(start.marker);
  useEffect(() => {
    marker.current = start.marker;
  }, [start.marker]);

  const check = useCallback(async () => {
    const reply = await ask<{ marker: string; job: JobView | null }>(
      `/api/planos/${planId}/estado`,
    );
    if (!reply.ok) return;
    setJob(reply.data.job);
    if (reply.data.marker !== marker.current) {
      marker.current = reply.data.marker;
      refresh();
    }
  }, [planId, refresh]);

  const often = busy(job);
  useEffect(() => {
    const look = (): void => {
      if (document.visibilityState === "visible") void check();
    };
    const first = window.setTimeout(() => void check(), 0);
    const timer = window.setInterval(look, often ? BUSY_POLL_MS : IDLE_POLL_MS);
    document.addEventListener("visibilitychange", look);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [check, often]);

  return { job, check };
}
