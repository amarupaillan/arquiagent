"use client";

import type { Drawing } from "@arquiagent/plan-core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";

import type { JobView } from "../../lib/plans/jobs";
import type { PlanMessage } from "../../lib/plans/state";
import { Button } from "../ui/button";
import { Composer } from "./composer";
import { Message, Said } from "./conversation";
import { BackIcon, UndoIcon } from "./icons";
import type { PreparedPhoto } from "./photo";
import type { Ghosts } from "./plan-view";
import { ask, messageForm } from "./request";
import { Sheet } from "./sheet";

export interface WorkspacePlan {
  id: string;
  name: string;
  version: number;
  /** null: todavía no hay nada dibujado. */
  drawing: Drawing | null;
  changed: string[];
  ghosts: Ghosts | null;
  pending: boolean;
  canUndo: boolean;
  /** Versión y propuesta que se están viendo: va con cada cambio, para no tocar algo no visto. */
  seen: string;
  messages: PlanMessage[];
  /** Lectura en curso al abrir la página; después la pantalla pregunta cómo va. */
  job: JobView | null;
  marker: string;
}

interface WorkspaceProps {
  plan: WorkspacePlan;
  learned: string[];
  canDraw: boolean;
  remember: (text: string) => Promise<string | null>;
}

const BUSY_POLL_MS = 1500;
const IDLE_POLL_MS = 15_000;

export function Workspace({ plan, learned, canDraw, remember }: WorkspaceProps) {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const [job, setJob] = useState<JobView | null>(plan.job);
  const [draft, setDraft] = useState<{ said: string; photo: string | null } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<"aceptar" | "deshacer" | "reintentar" | null>(null);
  const [exported, setExported] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useKeyboardHeight();

  const last = plan.messages.at(-1);
  const unanswered = last !== undefined && last.reply === null;
  // Entre que la lectura termina y llega el plano nuevo, sigue en curso: todavía no hay nada que ver.
  const working =
    draft !== null || (job !== null && job.error === null) || (refreshing && unanswered);
  const busy = deciding !== null || refreshing;
  // Aceptar no cambia el dibujo: se muestra en tinta al tiro, sin esperar al servidor.
  const pending = plan.pending && deciding !== "aceptar";
  // Exportar también acepta, pero responde en otra pestaña o como descarga: hay que ir a mirar.
  const exporting = plan.pending && exported === plan.seen;
  const failure = !working && unanswered ? (job?.error ?? "No alcancé a responder esto.") : null;

  const refresh = useCallback(() => startTransition(() => router.refresh()), [router]);

  // La lectura corre en el servidor: aquí solo se pregunta cómo va.
  const marker = useRef(plan.marker);
  useEffect(() => {
    marker.current = plan.marker;
  }, [plan.marker]);
  const check = useCallback(async () => {
    const reply = await ask<{ marker: string; job: JobView | null }>(
      `/api/planos/${plan.id}/estado`,
    );
    if (!reply.ok) return;
    setJob(reply.data.job);
    if (reply.data.marker !== marker.current) {
      marker.current = reply.data.marker;
      refresh();
    }
  }, [plan.id, refresh]);

  useEffect(() => {
    const first = window.setTimeout(() => void check(), 0);
    const timer = window.setInterval(
      () => {
        if (document.visibilityState === "visible") void check();
      },
      working || unanswered || exporting ? BUSY_POLL_MS : IDLE_POLL_MS,
    );
    const back = (): void => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", back);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [check, working, unanswered, exporting]);

  // El mensaje recién enviado se muestra al tiro; cuando llega el guardado, se bota el borrador. Se
  // mira cuál es el último y no cuántos hay: repetir uno que falló ocupa el lugar del anterior.
  const lastId = last?.id;
  const [drawnId, setDrawnId] = useState(lastId);
  if (lastId !== drawnId) {
    setDrawnId(lastId);
    setDraft(null);
  }

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [lastId, draft, last?.reply, failure]);

  const send = async (said: string, photo: PreparedPhoto | null): Promise<boolean> => {
    setProblem(null);
    setDraft({ said, photo: photo?.url ?? null });
    const reply = await ask(`/api/planos/${plan.id}/mensajes`, {
      method: "POST",
      body: messageForm({ said, photo: photo?.blob ?? null, seen: plan.seen }),
    });
    if (!reply.ok) {
      setDraft(null);
      setProblem(reply.message);
      // La pantalla quedó atrás: se muestra la última versión y lo escrito sigue en la caja.
      if (reply.code === "STALE") refresh();
      return false;
    }
    await check();
    return true;
  };

  const decide = async (decision: "aceptar" | "deshacer"): Promise<void> => {
    setProblem(null);
    setDeciding(decision);
    const reply = await ask(`/api/planos/${plan.id}/decidir`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, seen: plan.seen }),
    });
    if (!reply.ok) setProblem(reply.message);
    startTransition(() => {
      router.refresh();
      setDeciding(null);
    });
  };

  const retry = async (): Promise<void> => {
    setProblem(null);
    setDeciding("reintentar");
    const reply = await ask(`/api/planos/${plan.id}/reintentar`, { method: "POST" });
    if (!reply.ok) setProblem(reply.message);
    await check();
    setDeciding(null);
  };

  const rememberAndRefresh = async (text: string): Promise<string | null> => {
    const failed = await remember(text);
    if (failed === null) refresh();
    return failed;
  };

  const photo = plan.messages.findLast((message) => message.hasPhoto);
  const photoUrl = draft?.photo ?? (photo ? `/api/planos/${plan.id}/foto/${photo.id}` : null);

  return (
    <main className="flex h-[var(--app-height,100dvh)] flex-col overflow-hidden">
      <header className="flex shrink-0 items-center gap-2 px-3 pt-3 lg:px-4">
        <Button asChild variant="ghost" size="touch" className="px-3">
          <Link href="/planos">
            <BackIcon />
            Mis planos
          </Link>
        </Button>
        <h1 className="sr-only">{plan.name}</h1>
        <div className="ml-auto flex items-center gap-2">
          {canDraw && plan.canUndo && !pending ? (
            <Button
              type="button"
              variant="ghost"
              size="touch"
              className="px-3"
              disabled={busy || working}
              onClick={() => void decide("deshacer")}
            >
              <UndoIcon />
              Deshacer
            </Button>
          ) : null}
          {canDraw && plan.drawing ? (
            <>
              {(["pdf", "dxf"] as const).map((format) => (
                <ExportButton
                  key={format}
                  planId={plan.id}
                  seen={plan.seen}
                  format={format}
                  disabled={working || busy}
                  onExport={() => setExported(plan.seen)}
                />
              ))}
            </>
          ) : null}
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-rows-[11fr_9fr] lg:grid-cols-[minmax(0,1fr)_26rem] lg:grid-rows-1">
        <Sheet
          name={plan.name}
          version={plan.pending ? plan.version + 1 : plan.version}
          drawing={plan.drawing}
          changed={pending ? plan.changed : []}
          ghosts={pending ? plan.ghosts : null}
          pending={pending}
          photo={photoUrl}
          working={working || busy}
          canDraw={canDraw}
          deciding={busy || working}
          onAccept={() => void decide("aceptar")}
          onUndo={() => void decide("deshacer")}
        />
        <section
          aria-label="Conversación"
          className="border-line flex min-h-0 min-w-0 flex-col border-t lg:border-t-0 lg:border-l"
        >
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
            <ol className="space-y-6">
              {plan.messages.map((message) => (
                <Message
                  key={message.id}
                  planId={plan.id}
                  message={message}
                  last={message === last && draft === null}
                  canDraw={canDraw && !working}
                  learned={learned}
                  onAnswer={(text) => void send(text, null)}
                  onRemember={rememberAndRefresh}
                />
              ))}
              {draft ? (
                <li>
                  <Said text={draft.said} photo={draft.photo} />
                </li>
              ) : null}
            </ol>
            <div aria-live="polite" className="mt-3">
              {working ? <Progress job={job} first={plan.drawing === null} /> : null}
              {failure && canDraw ? (
                <div className="bg-redline-soft rounded-lg p-3">
                  <p>{failure}</p>
                  <Button
                    type="button"
                    size="touch"
                    className="mt-3"
                    disabled={busy}
                    onClick={() => void retry()}
                  >
                    Volver a intentar
                  </Button>
                </div>
              ) : null}
            </div>
            <div ref={end} />
          </div>
          {problem ? (
            <p role="alert" className="bg-redline-soft text-redline px-4 py-3 text-base">
              {problem}
            </p>
          ) : null}
          {canDraw ? (
            <Composer disabled={working || busy} onSend={send} />
          ) : (
            <p className="border-line text-ink-soft border-t p-4 text-base">
              Su cuenta puede ver este plano, pero no cambiarlo.
            </p>
          )}
        </section>
      </div>
    </main>
  );
}

function Progress({ job, first }: { job: JobView | null; first: boolean }) {
  const text =
    job?.step === "checking"
      ? "Revisando las medidas"
      : job?.step === "repairing"
        ? "Corrigiendo lo que no calza"
        : first
          ? "Leyendo el croquis"
          : "Pensando el cambio";
  return (
    <p className="text-pencil font-medium">
      {text}…{" "}
      {job && job.seconds > 2 ? (
        <span className="text-ink-soft font-normal" aria-hidden="true">
          {job.seconds} segundos
        </span>
      ) : null}
      {job && job.seconds > 20 ? (
        <span className="text-ink-soft block text-base font-normal">
          Puede demorar hasta un minuto. Si sale de la app, sigo trabajando.
        </span>
      ) : null}
    </p>
  );
}

/**
 * Formulario normal, no fetch: así el iPad abre o guarda el archivo como cualquier otro. El PDF se
 * abre en otra pestaña; el DXF se descarga sin salir de aquí.
 */
function ExportButton({
  planId,
  seen,
  format,
  disabled,
  onExport,
}: {
  planId: string;
  seen: string;
  format: "pdf" | "dxf";
  disabled: boolean;
  onExport: () => void;
}) {
  return (
    <form
      method="post"
      action={`/api/planos/${planId}/exportar`}
      target={format === "pdf" ? "_blank" : undefined}
      onSubmit={onExport}
    >
      <input type="hidden" name="formato" value={format} />
      <input type="hidden" name="seen" value={seen} />
      <Button type="submit" variant="outline" size="touch" disabled={disabled}>
        {format === "pdf" ? "Abrir PDF" : "Guardar DXF"}
      </Button>
    </form>
  );
}

/** Con el teclado del iPad abierto, la app ocupa solo lo que queda libre. */
function useKeyboardHeight(): void {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const root = document.documentElement;
    const fit = (): void => {
      if (Math.abs(view.scale - 1) > 0.05) return;
      root.style.setProperty("--app-height", `${Math.round(view.height)}px`);
      window.scrollTo(0, 0);
    };
    fit();
    view.addEventListener("resize", fit);
    return () => {
      view.removeEventListener("resize", fit);
      root.style.removeProperty("--app-height");
    };
  }, []);
}
