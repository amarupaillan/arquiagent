/** Pedidos de la pantalla al servidor, con los errores ya en palabras simples. */

export type Reply<T> =
  /** `repeated`: ya estaba hecho de antes, y esta vez solo se contestó de nuevo. */
  | { ok: true; data: T; repeated?: boolean }
  /** `data`: lo que el servidor alcanzó a hacer antes de fallar. */
  | {
      ok: false;
      code: string | null;
      message: string;
      data: Partial<T>;
      /** No llegó respuesta: no se sabe si quedó hecho. */
      lost?: boolean;
    };

const OFFLINE = "No hay conexión con el computador. Revise el wifi y vuelva a intentarlo.";
/** Más que lo que demora la orden más lenta. Pasado esto, la red se cayó sin avisar. */
const PATIENCE_MS = 45_000;
const UNEXPECTED = "Algo falló. Vuelva a intentarlo.";

/** Un corte corto de wifi se pasa solo. */
const AGAIN_MS = 1_000;
/** Después de esto, pedir lo mismo ya es pedirlo otra vez. */
const SAME_MS = 2 * 60_000;

/** El último pedido que quedó sin respuesta: si lo repite, va con el mismo número y no se hace dos veces. */
let unanswered: { what: string; id: string; at: number } | null = null;

export async function ask<T>(path: string, init?: RequestInit): Promise<Reply<T>> {
  if (init?.method !== "POST") return patient<T>(path, init);
  const what = `${path} ${contentOf(init.body)}`;
  const same = unanswered?.what === what && Date.now() - unanswered.at < SAME_MS;
  const id = same && unanswered ? unanswered.id : newId();
  const headers = new Headers(init.headers);
  headers.set("X-Request-Id", id);
  const send = (): Promise<Reply<T>> => patient<T>(path, { ...init, headers });
  const started = Date.now();
  let reply = await send();
  // Una foto no se manda dos veces sola: con mala señal sería peor.
  if (!reply.ok && reply.lost && !hasPhoto(init.body) && Date.now() - started < PATIENCE_MS) {
    await new Promise((resolve) => setTimeout(resolve, AGAIN_MS));
    reply = await send();
  }
  // Una flecha apretada de nuevo es un paso más, no el mismo.
  if (!reply.ok && reply.lost) {
    unanswered = path.endsWith("/cambio") ? null : { what, id, at: Date.now() };
  } else if (reply.ok) unanswered = null;
  return reply;
}

const hasPhoto = (body: unknown): boolean => body instanceof FormData && body.has("photo");

/** Lo que se pide, sin lo que cambia solo entre un intento y otro. */
function contentOf(body: unknown): string {
  if (body instanceof FormData) {
    const photo = body.get("photo");
    return JSON.stringify([
      body.get("said"),
      body.get("plan"),
      photo instanceof Blob ? photo.size : 0,
    ]);
  }
  if (typeof body !== "string") return "";
  const changing = new Set(["seen", "view"]);
  return JSON.stringify(JSON.parse(body), (key, value) => (changing.has(key) ? undefined : value));
}

/** `crypto.randomUUID` no existe en el iPad cuando la dirección no es https. */
const newId = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

async function patient<T>(path: string, init?: RequestInit): Promise<Reply<T>> {
  // Una foto con mala señal puede demorar mucho y estar llegando igual: esa no se corta.
  if (init && hasPhoto(init.body)) return answered<T>(path, init);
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
    return { ...failure(OFFLINE), lost: true };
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
  if (response.ok && body === null) return { ...failure(OFFLINE), lost: true };
  if (response.ok) {
    const repeated = response.headers.get("x-repeated") !== null;
    return { ok: true, data: body as T, ...(repeated ? { repeated } : {}) };
  }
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
