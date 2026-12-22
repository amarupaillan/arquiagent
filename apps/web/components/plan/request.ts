/** Pedidos de la pantalla al servidor, con los errores ya en palabras simples. */

export type Reply<T> =
  | { ok: true; data: T }
  /** `data`: lo que el servidor alcanzó a hacer antes de fallar. */
  | { ok: false; code: string | null; message: string; data: Partial<T> };

const OFFLINE = "No hay conexión con el computador. Revise el wifi y vuelva a intentarlo.";
/** Más que lo que demora la orden más lenta. Pasado esto, la red se cayó sin avisar. */
const PATIENCE_MS = 45_000;
const UNEXPECTED = "Algo falló. Vuelva a intentarlo.";

export async function ask<T>(path: string, init?: RequestInit): Promise<Reply<T>> {
  // Una foto con mala señal puede demorar mucho y estar llegando igual: esa no se corta.
  if (init?.body instanceof FormData && init.body.has("photo")) return answered<T>(path, init);
  const patience = new AbortController();
  const timer = setTimeout(() => patience.abort(), PATIENCE_MS);
  try {
    return await answered<T>(path, { ...init, signal: patience.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function answered<T>(path: string, init: RequestInit): Promise<Reply<T>> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    return failure(OFFLINE);
  }
  if (response.redirected && new URL(response.url).pathname === "/ingresar") {
    const next = `${window.location.pathname}${window.location.search}`;
    // Recarga completa a propósito: con la sesión vencida no sirve nada de lo que hay en memoria.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`/ingresar?next=${encodeURIComponent(next)}`);
    return failure("Su sesión venció.");
  }
  const body = (await response.json().catch(() => null)) as
    (Partial<T> & { error?: { code?: string; message?: string } }) | null;
  // Llegó cortada: no se sabe si quedó guardado.
  if (response.ok && body === null) return failure(OFFLINE);
  if (response.ok) return { ok: true, data: body as T };
  return {
    ok: false,
    code: body?.error?.code ?? null,
    message: body?.error?.message ?? UNEXPECTED,
    data: body ?? {},
  };
}

const failure = (message: string) => ({ ok: false as const, code: null, message, data: {} });

export function messageForm(input: {
  said: string;
  photo: Blob | null;
  name?: string;
  seen?: string;
  plan?: string | null;
  answers?: string | null;
}): FormData {
  const form = new FormData();
  form.set("said", input.said);
  if (input.name) form.set("name", input.name);
  if (input.seen) form.set("seen", input.seen);
  if (input.plan) form.set("plan", input.plan);
  if (input.answers) form.set("answers", input.answers);
  if (input.photo) form.set("photo", input.photo, "croquis.jpg");
  return form;
}
