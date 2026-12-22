"use client";

import type { Drawing } from "@arquiagent/plan-core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";

import type { JobView } from "../../lib/plans/jobs";
import type { PlanMessage } from "../../lib/plans/state";
import { AppBar, HomeLink } from "../app-bar";
import { Button } from "../ui/button";
import { openQuestion } from "./answers";
import { Composer } from "./composer";
import { Message, Said } from "./conversation";
import { BackIcon, UndoIcon } from "./icons";
import type { PreparedPhoto } from "./photo";
import { type Ghosts, squareMetres } from "./plan-view";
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
  const { container: splitBox, ...split } = useSplit();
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
      body: messageForm({
        said,
        photo: photo?.blob ?? null,
        seen: plan.seen,
        // Con una pregunta abierta, tocar una opción o escribir abajo la responde: no acepta nada.
        answers: openQuestion(plan.messages),
      }),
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

  const area = plan.drawing?.rooms.reduce((sum, room) => sum + room.area_m2, 0) ?? 0;
  const meta = [
    `Versión ${plan.pending ? plan.version + 1 : plan.version}`,
    area > 0 ? squareMetres(area) : null,
    pending ? "Propuesta" : plan.drawing ? "Borrador" : null,
  ].filter((part): part is string => part !== null);

  return (
    <main className="flex h-[var(--app-height,100dvh)] flex-col overflow-hidden">
      <AppBar className="gap-1 sm:gap-2">
        <HomeLink compact />
        <Button asChild variant="ghost" className="px-2.5 sm:px-3">
          <Link href="/planos">
            <BackIcon />
            Mis planos
          </Link>
        </Button>
        <div className="border-line ml-1 min-w-0 flex-1 border-l pl-3">
          <h1 className="truncate text-lg leading-tight font-semibold">{plan.name}</h1>
          <p className="text-ink-soft truncate text-sm leading-tight sm:text-base">
            {meta.join(" · ")}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {canDraw && plan.canUndo && !pending ? (
            <Button
              type="button"
              variant="ghost"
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
      </AppBar>

      <div
        ref={splitBox}
        className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(22rem,27rem)] lg:grid-rows-1"
      >
        <div className="flex min-h-0 min-w-0 flex-col" style={{ flex: `${split.plan} 1 0` }}>
          <Sheet
            name={plan.name}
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
        </div>
        <SplitHandle split={split} />
        <section
          aria-label="Conversación"
          className="bg-sheet border-line flex min-h-0 min-w-0 flex-col border-t lg:border-t-0 lg:border-l"
          style={{ flex: `${1 - split.plan} 1 0` }}
        >
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-5">
            <ol className="space-y-7">
              {plan.messages.map((message, index) => (
                <Message
                  key={message.id}
                  planId={plan.id}
                  message={message}
                  asked={plan.messages[index - 1]?.reply?.details.questions ?? []}
                  last={message === last && draft === null}
                  canDraw={canDraw && !working}
                  learned={learned}
                  onAnswer={(text) => void send(text, null)}
                  onRemember={rememberAndRefresh}
                />
              ))}
              {draft ? (
                <li>
                  <Said
                    text={draft.said}
                    photo={draft.photo}
                    asked={last?.reply?.details.questions ?? []}
                  />
                </li>
              ) : null}
            </ol>
            <div aria-live="polite" className="mt-4">
              {working ? <Progress job={job} first={plan.drawing === null} /> : null}
              {failure && canDraw ? (
                <div className="bg-redline-soft rounded-xl p-4">
                  <p>{failure}</p>
                  <Button
                    type="button"
                    className="mt-3"
                    disabled={busy}
                    onClick={() => void retry()}
                  >
                    Volver a intentar
                  </Button>
                </div>
              ) : null}
            </div>
            <div ref={end} className="h-2" />
          </div>
          {problem ? (
            <p role="alert" className="bg-redline-soft text-redline px-5 py-3 text-base">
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

interface Split {
  /** Parte del alto para el plano, de 0,2 a 0,8. Solo cuenta en pantallas angostas (iPad vertical). */
  plan: number;
  set: (value: number) => void;
  drag: (clientY: number) => void;
}

const SPLIT_MIN = 0.22;
const SPLIT_MAX = 0.78;

function useSplit(): Split & { container: (node: HTMLDivElement | null) => void } {
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [plan, setPlan] = useState(0.52);
  const set = useCallback(
    (value: number) => setPlan(Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, value))),
    [],
  );
  return {
    container: setBox,
    plan,
    set,
    drag: (clientY) => {
      const rect = box?.getBoundingClientRect();
      if (!rect || rect.height === 0) return;
      set((clientY - rect.top) / rect.height);
    },
  };
}

/**
 * En el iPad vertical, plano y conversación se reparten el alto. Se arrastra la manilla, o se toca
 * uno de los dos lados para agrandarlo. En pantallas anchas van lado a lado y esto no se muestra.
 */
function SplitHandle({ split }: { split: Split }) {
  const dragging = useRef(false);
  const percent = Math.round(split.plan * 100);
  return (
    <div className="bg-paper border-line flex h-12 shrink-0 items-center gap-1 border-t px-2 lg:hidden">
      <button
        type="button"
        onClick={() => split.set(SPLIT_MAX)}
        aria-label="Agrandar el plano"
        disabled={split.plan >= SPLIT_MAX}
        className="text-ink-soft hover:bg-paper-deep hover:text-ink flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-base font-medium disabled:opacity-40"
      >
        <ChevronIcon up={false} />
        Plano
      </button>
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Repartir el alto entre plano y conversación"
        aria-valuemin={Math.round(SPLIT_MIN * 100)}
        aria-valuemax={Math.round(SPLIT_MAX * 100)}
        aria-valuenow={percent}
        aria-valuetext={`Plano ${percent} %`}
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === "ArrowUp") split.set(split.plan - 0.05);
          else if (event.key === "ArrowDown") split.set(split.plan + 0.05);
          else return;
          event.preventDefault();
        }}
        onPointerDown={(event) => {
          dragging.current = true;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (dragging.current) split.drag(event.clientY);
        }}
        onPointerUp={() => {
          dragging.current = false;
        }}
        onPointerCancel={() => {
          dragging.current = false;
        }}
        className="flex h-full flex-1 cursor-row-resize touch-none items-center justify-center rounded-lg"
      >
        <span className="bg-line-strong h-1.5 w-16 rounded-full" />
      </div>
      <button
        type="button"
        onClick={() => split.set(SPLIT_MIN)}
        aria-label="Agrandar la conversación"
        disabled={split.plan <= SPLIT_MIN}
        className="text-ink-soft hover:bg-paper-deep hover:text-ink flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-base font-medium disabled:opacity-40"
      >
        <ChevronIcon up />
        Conversación
      </button>
    </div>
  );
}

function ChevronIcon({ up }: { up: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={up ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} />
    </svg>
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
    <p className="text-pencil bg-pencil-soft rounded-xl px-4 py-3 font-medium">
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
      <Button
        type="submit"
        variant="outline"
        disabled={disabled}
        className="px-3 sm:px-4"
        title={format === "pdf" ? "Se abre en otra pestaña" : "Se descarga al iPad"}
      >
        {format === "pdf" ? "Abrir PDF" : "Descargar DXF"}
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
