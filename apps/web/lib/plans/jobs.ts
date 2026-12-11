import "server-only";

/**
 * Lecturas en curso. La IA demora entre 5 segundos y un minuto: corre en el servidor y la pantalla
 * pregunta cómo va, así el iPad puede cambiar de app sin cortar nada. Vive en memoria de un solo
 * proceso (la app corre en un computador). Si el proceso se reinicia, el mensaje queda sin respuesta
 * y la pantalla ofrece volver a intentarlo.
 */
export type JobStep = "reading" | "checking" | "repairing";

export interface JobState {
  intentId: string;
  step: JobStep;
  startedAt: number;
  error: string | null;
}

// En el build de producción las rutas y las páginas pueden cargar copias distintas del módulo.
const KEY = Symbol.for("arquiagent.sketch-jobs");
type Registry = Map<string, JobState>;
const registry = ((globalThis as Record<symbol, unknown>)[KEY] ??= new Map()) as Registry;

/** Arranca una lectura. Devuelve false si ese plano ya tiene una en curso. */
export function startJob(
  planId: string,
  intentId: string,
  run: (onStep: (step: JobStep) => void) => Promise<void>,
): boolean {
  const running = registry.get(planId);
  if (running && running.error === null) return false;
  const state: JobState = { intentId, step: "reading", startedAt: Date.now(), error: null };
  registry.set(planId, state);
  void run((step) => {
    state.step = step;
  })
    .then(() => {
      if (registry.get(planId) === state) registry.delete(planId);
    })
    .catch((error: unknown) => {
      state.error =
        error instanceof Error && error.name === "SketchError"
          ? error.message
          : "Algo falló al leer el mensaje. Vuelva a intentarlo.";
    });
  return true;
}

export function jobOf(planId: string): JobState | null {
  return registry.get(planId) ?? null;
}

export const isWorking = (job: JobState | null): boolean => job !== null && job.error === null;

/** Lo que la pantalla muestra de una lectura. */
export interface JobView {
  messageId: string;
  step: JobStep;
  seconds: number;
  error: string | null;
}

export function jobView(planId: string): JobView | null {
  const job = jobOf(planId);
  if (job === null) return null;
  return {
    messageId: job.intentId,
    step: job.step,
    seconds: Math.round((Date.now() - job.startedAt) / 1000),
    error: job.error,
  };
}
