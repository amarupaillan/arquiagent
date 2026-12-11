/**
 * Semáforo de concurrencia. Cada CLI (suscripción compartida con los agentes de Raven) tiene
 * uno con máximo 2 llamadas simultáneas (D44). La clave es el binario, no la instancia: el
 * principal y el respaldo que usen la misma CLI comparten el mismo semáforo.
 */
export interface Limiter {
  run<T>(task: () => Promise<T>): Promise<T>;
}

export const CLI_MAX_CONCURRENCY = 2;

export function createLimiter(max: number): Limiter {
  let active = 0;
  const waiting: Array<() => void> = [];

  const acquire = (): Promise<void> => {
    if (active < max) {
      active += 1;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => waiting.push(resolve));
  };
  const release = (): void => {
    const next = waiting.shift();
    // Se traspasa el turno directamente: `active` no baja y no hay carrera.
    if (next) next();
    else active -= 1;
  };

  return {
    async run<T>(task: () => Promise<T>): Promise<T> {
      await acquire();
      try {
        return await task();
      } finally {
        release();
      }
    },
  };
}

const registry = new Map<string, Limiter>();

/** Semáforo compartido por clave (p. ej. "claude", "codex"). Siempre la misma instancia. */
export function sharedLimiter(key: string): Limiter {
  let limiter = registry.get(key);
  if (!limiter) {
    limiter = createLimiter(CLI_MAX_CONCURRENCY);
    registry.set(key, limiter);
  }
  return limiter;
}
