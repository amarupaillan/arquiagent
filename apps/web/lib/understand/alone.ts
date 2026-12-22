// En el build de producción las rutas pueden cargar copias distintas del módulo.
const KEY = Symbol.for("arquiagent.orders");

/**
 * Una orden a la vez por plano. null: ya hay una en curso. No se hace fila: la segunda se pensó
 * mirando un plano que la primera puede cambiar, y una fila larga gasta sin que nadie la espere.
 */
export async function alone<T>(planId: string, run: () => Promise<T>): Promise<T | null> {
  const busy = ((globalThis as Record<symbol, unknown>)[KEY] ??= new Set()) as Set<string>;
  if (busy.has(planId)) return null;
  busy.add(planId);
  try {
    return await run();
  } finally {
    busy.delete(planId);
  }
}
