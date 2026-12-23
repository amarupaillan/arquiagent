import type { SceneDoc } from "@arquiagent/scene-core";
import { useCallback, useEffect, useRef, useState } from "react";

import type { PhotoFacts } from "../../lib/photos/types";
import { isActive, type RenderJob, type RenderOffer, type SizeKey } from "../../lib/renders/types";
import { ask } from "../plan/request";

const EVERY_MS = 5_000;
/** El servidor baja los 3D de la librería antes de contestar. */
const SEND_MS = 120_000;

export interface NewRender {
  revision: string;
  scene: SceneDoc;
  camera: PhotoFacts["camera"];
  size: SizeKey;
  aspect: number;
  /** Acepta que un producto cuyo 3D no llega salga con su forma simple. */
  plain_models?: true;
}

/** Por qué no quedó pedido. */
export interface Refused {
  message: string;
  /** Se puede mandar igual, con la forma simple de ese producto. */
  plain: boolean;
}

export interface Renders {
  /** Con qué se calculan y cuánto queda. null: todavía no contesta. */
  offer: RenderOffer | null;
  /** El que se muestra: en camino, o el que terminó mientras miraba. */
  job: RenderJob | null;
  /** Cuántos quedaron listos mirando: cambia cuando hay una foto nueva. */
  ready: number;
  /** null: quedó pedido. Si no, por qué no. */
  send: (order: NewRender) => Promise<Refused | null>;
  cancel: (id: string) => Promise<void>;
  /** Ya vio cómo terminó. */
  forget: () => void;
  /** Vuelve a preguntar cuánto queda del mes. */
  refresh: () => void;
}

/** Los renders de un plano. Los calcula el servidor: aquí solo se pregunta cómo van. */
export function useRenders(planId: string): Renders {
  const [state, setState] = useState<{ jobs: RenderJob[]; offer: RenderOffer | null }>({
    jobs: [],
    offer: null,
  });
  /** Los que vio en camino: solo de esos se avisa cómo terminaron. */
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  const gone = useRef(false);

  const load = useCallback(async (): Promise<void> => {
    const reply = await ask<{ jobs: RenderJob[]; offer: RenderOffer }>(
      `/api/planos/${planId}/renders`,
    );
    if (gone.current || !reply.ok) return;
    const { jobs, offer } = reply.data;
    setState({ jobs, offer });
    const active = jobs.filter(isActive).map((job) => job.id);
    setSeen((before) =>
      active.every((id) => before.has(id)) ? before : new Set([...before, ...active]),
    );
  }, [planId]);

  useEffect(() => {
    gone.current = false;
    const first = setTimeout(() => void load(), 0);
    return () => {
      gone.current = true;
      clearTimeout(first);
    };
  }, [load]);

  const waiting = state.jobs.some(isActive);
  useEffect(() => {
    if (!waiting) return;
    // Con la pantalla apagada no se pregunta; al volver, al tiro.
    const now = (): void => {
      if (document.visibilityState !== "hidden") void load();
    };
    const timer = setInterval(now, EVERY_MS);
    document.addEventListener("visibilitychange", now);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", now);
    };
  }, [waiting, load]);

  const mine = state.jobs.filter((job) => seen.has(job.id));
  return {
    offer: state.offer,
    job: mine.find(isActive) ?? mine[0] ?? null,
    ready: mine.filter((job) => job.state === "ready").length,
    send: async (order) => {
      const reply = await ask<{ job: RenderJob; again: boolean }>(
        `/api/planos/${planId}/renders`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(order),
        },
        SEND_MS,
      );
      if (!reply.ok) return { message: reply.message, plain: reply.code === "MODEL_MISSING" };
      const { job } = reply.data;
      setSeen((before) => new Set([...before, job.id]));
      setState((before) => ({
        ...before,
        jobs: [job, ...before.jobs.filter((other) => other.id !== job.id)],
      }));
      return null;
    },
    cancel: async (id) => {
      await ask(`/api/planos/${planId}/renders/${id}`, { method: "DELETE" });
      await load();
    },
    forget: () => setSeen(new Set(state.jobs.filter((job) => isActive(job)).map((job) => job.id))),
    refresh: () => void load(),
  };
}
