import "server-only";

/**
 * Lecturas en curso. La IA demora entre 5 segundos y un minuto: corre en el servidor y la pantalla
 * pregunta cómo va, así el iPad puede cambiar de app sin cortar nada. Vive en memoria de un solo
 * proceso (la app corre en un computador). Si el proceso se reinicia, el mensaje queda sin respuesta
 * y la pantalla ofrece volver a intentarlo.
 */
export type JobStep = "reading" | "checking" | "repairing";

export interface JobState {
  step: JobStep;
  startedAt: number;
  error: string | null;
}

// En el build de producción las rutas y las páginas pueden cargar copias distintas del módulo.
const KEY = Symbol.for("arquiagent.sketch-jobs");
interface Registry {
  jobs: Map<string, JobState>;
  /** Último cambio de cada plano que todavía se está guardando. */
  changes: Map<string, Promise<void>>;
}
const { jobs, changes } = ((globalThis as Record<symbol, unknown>)[KEY] ??= {
  jobs: new Map(),
  changes: new Map(),
}) as Registry;

/** Los cambios de un mismo plano van de a uno: el siguiente espera y ve lo que dejó el anterior. */
export function oneAtATime<T>(planId: string, change: () => Promise<T>): Promise<T> {
  const result = (changes.get(planId) ?? Promise.resolve()).then(change);
  const done = result.then(
    () => undefined,
    () => undefined,
  );
  changes.set(planId, done);
  void done.then(() => {
    if (changes.get(planId) === done) changes.delete(planId);
  });
  return result;
}

/** Arranca una lectura. Se llama dentro de `oneAtATime` y con `isWorking` ya revisado. */
export function startJob(
  planId: string,
  run: (onStep: (step: JobStep) => void) => Promise<void>,
): void {
  const state: JobState = { step: "reading", startedAt: Date.now(), error: null };
  jobs.set(planId, state);
  void run((step) => {
    state.step = step;
  })
    .then(() => {
      if (jobs.get(planId) === state) jobs.delete(planId);
    })
    .catch((error: unknown) => {
      state.error =
        error instanceof Error && error.name === "SketchError"
          ? error.message
          : "Algo falló al leer el mensaje. Vuelva a intentarlo.";
    });
}

export function jobOf(planId: string): JobState | null {
  return jobs.get(planId) ?? null;
}

export const isWorking = (job: JobState | null): boolean => job !== null && job.error === null;

/** Lo que la pantalla muestra de una lectura. */
export interface JobView {
  step: JobStep;
  seconds: number;
  error: string | null;
}

export function jobView(planId: string): JobView | null {
  const job = jobOf(planId);
  if (job === null) return null;
  return {
    step: job.step,
    seconds: Math.round((Date.now() - job.startedAt) / 1000),
    error: job.error,
  };
}
