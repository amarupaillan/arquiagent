"use client";

import type { Doc } from "@arquiagent/plan-core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { PlanVersion } from "../../lib/plans/state";
import type { VersionDocs } from "./history";
import { ask } from "./request";

/**
 * Los dibujos de las versiones guardadas. Se piden una vez, cuando la pantalla ya está lista, y
 * después solo las nuevas: una versión guardada no cambia nunca.
 */
export function useVersions(
  planId: string,
  versions: readonly PlanVersion[],
): { docs: VersionDocs; retry: () => void } {
  const [docs, setDocs] = useState<ReadonlyMap<string, Doc>>(new Map());
  const [failed, setFailed] = useState(false);
  const loading = useRef(false);
  const missing = versions.filter((version) => !docs.has(version.id));
  const from = missing.length > 0 ? Math.min(...missing.map((version) => version.seq)) : null;

  const load = useCallback(
    async (seq: number): Promise<void> => {
      if (loading.current) return;
      loading.current = true;
      const reply = await ask<{ versions: Array<{ id: string; doc: Doc }> }>(
        `/planos/${planId}/versiones?desde=${seq}`,
      );
      loading.current = false;
      setFailed(!reply.ok);
      if (!reply.ok) return;
      setDocs(
        (before) => new Map([...before, ...reply.data.versions.map((v) => [v.id, v.doc] as const)]),
      );
    },
    [planId],
  );

  useEffect(() => {
    if (from === null || failed) return;
    const timer = window.setTimeout(() => void load(from), 0);
    return () => window.clearTimeout(timer);
  }, [from, failed, load]);

  return {
    docs: useMemo<VersionDocs>(() => {
      if (failed) return { kind: "error" };
      return docs.size === 0 ? { kind: "loading" } : { kind: "ready", docs };
    }, [docs, failed]),
    retry: () => setFailed(false),
  };
}
