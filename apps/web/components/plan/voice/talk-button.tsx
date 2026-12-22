"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";

import { Button } from "../../ui/button";
import { TalkController, type TalkOptions, type TalkState } from "./controller";
import { spaceIsTaken } from "./keys";
import { pickEngine, readSupport } from "./pick-engine";
import { REASON_TEXT } from "./reasons";

export interface TalkButtonProps {
  /** Lo que dijo, listo para mandar. */
  onText: (text: string) => void;
  /** Lo que se va entendiendo mientras habla. */
  onInterim?: (text: string) => void;
  onState?: (state: TalkState) => void;
  disabled?: boolean;
  /** Plano abierto. Hace falta para grabar cuando el navegador no sabe escuchar. */
  projectId?: string;
  /** Lo que va entendiendo se muestra debajo: para un botón que está arriba en la página. */
  below?: boolean;
}

const READY: TalkState = { phase: "ready" };
/** Antes de que la página termine de cargar no hay cómo escuchar. */
const NOT_READY: TalkOptions = {
  pick: () => ({ ok: false, reason: "failed" }),
  onText: () => undefined,
};
/** El navegador manda un clic justo después de soltar el dedo: ese ya se atendió. */
const CLICK_AFTER_POINTER_MS = 700;

/** Botón para hablar: mantener apretado, o tocar para empezar y tocar para terminar. */
export function TalkButton({
  onText,
  onInterim,
  onState,
  disabled = false,
  projectId,
  below = false,
}: TalkButtonProps) {
  const [talk] = useState(() => new TalkController(NOT_READY));
  const latest = useRef({ onState, disabled });
  useEffect(() => {
    latest.current = { onState, disabled };
    talk.update({
      pick: (speechOff) => pickEngine(readSupport(), { speechOff, projectId }),
      onText,
      onInterim,
    });
  });
  const state = useSyncExternalStore(talk.subscribe, talk.getState, () => READY);
  const button = useRef<HTMLButtonElement>(null);
  const pointerAt = useRef(-Infinity);
  const helpId = useId();

  useEffect(() => {
    const stop = talk.subscribe(() => latest.current.onState?.(talk.getState()));
    const hidden = (): void => {
      if (document.visibilityState === "hidden") talk.finish();
    };
    document.addEventListener("visibilitychange", hidden);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", hidden);
      talk.reset();
    };
  }, [talk]);

  // Mantener la barra espaciadora, si no está escribiendo.
  useEffect(() => {
    let held = false;
    const down = (event: KeyboardEvent): void => {
      if (event.code !== "Space" || event.ctrlKey || event.metaKey || event.altKey) return;
      if (spaceIsTaken(event.target, button.current)) return;
      event.preventDefault();
      if (event.repeat || held || (latest.current.disabled && canStart(talk.getState()))) return;
      held = true;
      talk.press();
    };
    const up = (event: KeyboardEvent): void => {
      if (event.code !== "Space" || !held) return;
      event.preventDefault();
      held = false;
      talk.release();
    };
    // Si cambia de ventana con la tecla abajo, el "soltar" no llega nunca.
    const away = (): void => {
      if (!held) return;
      held = false;
      talk.finish();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", away);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", away);
    };
  }, [talk]);

  const listening = state.phase === "listening";
  const understanding = state.phase === "understanding";
  return (
    <div className="relative">
      {state.phase === "ready" ? null : (
        <div
          className={`glass bg-white/95! absolute z-30 w-[min(26rem,calc(100vw-2rem))] space-y-2 rounded-xl p-3 ${
            below
              ? "shadow-lift top-[calc(100%+0.75rem)] right-0"
              : "bottom-[calc(100%+1.25rem)] left-1/2 -translate-x-1/2"
          }`}
        >
          {state.phase === "review" ? (
            <Review
              text={state.text}
              onSend={(text) => talk.send(text)}
              onDrop={() => talk.reset()}
            />
          ) : null}
          {(listening || understanding) && state.interim ? (
            <p className="bg-paper-deep rounded-xl px-4 py-3 text-lg">{state.interim}</p>
          ) : null}
          {helpText(state) ? (
            <p aria-hidden="true" className="px-1 text-lg">
              {helpText(state)}
            </p>
          ) : null}
          {state.phase === "failed" ? (
            <div role="alert" className="bg-doubt-soft text-ink rounded-xl px-4 py-3 text-lg">
              <p className="font-semibold">{REASON_TEXT[state.reason].what}</p>
              <p>{REASON_TEXT[state.reason].todo}</p>
              <Button type="button" variant="outline" className="mt-3" onClick={() => talk.reset()}>
                Cerrar
              </Button>
            </div>
          ) : null}
        </div>
      )}
      <button
        ref={button}
        type="button"
        // Mientras escucha nunca se desactiva: hay que poder terminar.
        disabled={(disabled && canStart(state)) || state.phase === "review"}
        aria-disabled={understanding}
        aria-pressed={listening}
        aria-describedby={helpId}
        onPointerDown={(event) => {
          if (event.button !== 0 || !event.isPrimary) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          talk.press();
        }}
        onPointerUp={(event) => {
          pointerAt.current = event.timeStamp;
          talk.release();
        }}
        onPointerCancel={() => talk.release()}
        onClick={(event) => {
          // Sin dedo es Enter o un lector de pantalla.
          if (event.timeStamp - pointerAt.current > CLICK_AFTER_POINTER_MS) talk.toggle();
        }}
        onContextMenu={(event) => event.preventDefault()}
        title="Mantenga apretado mientras habla, o toque una vez para empezar"
        className={`flex min-h-13 min-w-27 touch-none items-center justify-center gap-2 rounded-lg border-2 px-3 text-lg font-medium whitespace-nowrap select-none sm:min-w-38 [-webkit-touch-callout:none] disabled:opacity-45 aria-disabled:opacity-45 ${
          listening
            ? "border-redline bg-redline text-white"
            : "border-ink bg-ink hover:bg-ink/88 text-white"
        }`}
      >
        {listening ? <Level value={state.level} /> : <MicrophoneIcon />}
        {listening ? "Escuchando" : understanding ? "Entendiendo…" : "Hablar"}
      </button>
      <p id={helpId} role="status" className="sr-only">
        {helpText(state)}
      </p>
    </div>
  );
}

const canStart = (state: TalkState): boolean => state.phase === "ready" || state.phase === "failed";

function helpText(state: TalkState): string {
  switch (state.phase) {
    case "ready":
      return "Mantenga apretado mientras habla, o toque una vez para empezar.";
    case "listening":
      if (state.left !== null) return `Quedan ${state.left} segundos.`;
      return state.latched ? "Toque de nuevo para terminar." : "Suelte para terminar.";
    case "understanding":
      return "Un momento.";
    case "review":
      return "No estoy seguro de haber escuchado bien. Revise el texto antes de mandarlo.";
    case "failed":
      return "";
  }
}

function Review({
  text,
  onSend,
  onDrop,
}: {
  text: string;
  onSend: (text: string) => void;
  onDrop: () => void;
}) {
  const [draft, setDraft] = useState(text);
  const fieldId = useId();
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSend(draft);
      }}
    >
      <label htmlFor={fieldId} className="text-base font-semibold">
        Esto escuché
      </label>
      <textarea
        id={fieldId}
        rows={2}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        className="border-input bg-paper focus-visible:outline-ring w-full resize-none rounded-xl border px-3.5 py-2.5 text-lg focus-visible:bg-white focus-visible:outline-3 focus-visible:outline-offset-1"
      />
      <div className="flex gap-3">
        <Button type="submit" size="lg" className="flex-1" disabled={draft.trim() === ""}>
          Mandar
        </Button>
        <Button type="button" size="lg" variant="outline" onClick={onDrop}>
          Borrar
        </Button>
      </div>
    </form>
  );
}

/** Cinco barras que suben con la voz: muestran que sí está escuchando. */
function Level({ value }: { value: number }) {
  return (
    <span aria-hidden="true" className="flex h-6 items-center gap-1">
      {[0.5, 0.8, 1, 0.8, 0.5].map((share, index) => (
        <span
          key={index}
          className="h-full w-1.5 origin-center rounded-full bg-white transition-transform duration-100 motion-reduce:transition-none"
          style={{ transform: `scaleY(${Math.max(0.15, value * share)})` }}
        />
      ))}
    </span>
  );
}

function MicrophoneIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6" />
    </svg>
  );
}
