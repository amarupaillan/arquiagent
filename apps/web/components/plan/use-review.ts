"use client";

import type { Doc } from "@arquiagent/plan-core";
import { useEffect, useMemo, useState } from "react";

import { type Finding, reviewPlan, type Written } from "./review";
import type { ReviewAnswer, ReviewAsk } from "./review.worker";
import { BIG_PLAN } from "./use-laid-out";

interface Answered {
  doc: Doc | null;
  written: readonly Written[];
  findings: Finding[];
}
const NONE: Answered = { doc: null, written: [], findings: [] };
const NOTHING_WRITTEN: readonly Written[] = [];

/**
 * La revisión del plano, sola y con cada cambio. En un plano grande toma más de un segundo en un iPad:
 * se hace en otro hilo, para que abrir y corregir no esperen, y los avisos llegan un momento después.
 * Mientras tanto siguen los de antes, con `pending`.
 */
export function useReview(
  doc: Doc,
  written: readonly Written[] = NOTHING_WRITTEN,
): { findings: Finding[]; pending: boolean } {
  const big = Object.keys(doc.equipment).length > BIG_PLAN;
  const here = useMemo(() => (big ? null : reviewPlan(doc, written)), [big, doc, written]);
  const [there, setThere] = useState(NONE);

  // Un hilo por pedido, que se cierra al contestar o cuando el plano vuelve a cambiar: así no queda
  // ocupando memoria ni calculando algo que ya no sirve.
  useEffect(() => {
    if (!big) return;
    const other = new Worker(new URL("./review.worker.ts", import.meta.url), { type: "module" });
    other.addEventListener("message", ({ data }: MessageEvent<ReviewAnswer>) => {
      setThere({ doc, written, findings: data.findings });
      other.terminate();
    });
    // Sin el otro hilo se revisa acá: demora, pero no se pierde ningún aviso.
    other.addEventListener("error", () =>
      setThere({ doc, written, findings: reviewPlan(doc, written) }),
    );
    const ask: ReviewAsk = { doc, written };
    other.postMessage(ask);
    return () => other.terminate();
  }, [big, doc, written]);

  return {
    findings: here ?? there.findings,
    pending: big && (there.doc !== doc || there.written !== written),
  };
}
