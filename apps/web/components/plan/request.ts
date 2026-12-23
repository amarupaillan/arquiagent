/** Pedidos de la pantalla al servidor, con los errores ya en palabras simples. */

export type Reply<T> =
  /** `repeated`: ya estaba hecho de antes, y esta vez solo se contestó de nuevo. */
  | { ok: true; data: T; repeated?: boolean; /** Él lo pidió de nuevo. */ again?: boolean }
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

/** Lo que sirve para saber si dos pedidos son el mismo. */
interface Asked {
  what: string;
  /** A qué contesta o de qué habla. Al reintentar puede faltar; si está y es otro, es otro pedido. */
  about: Record<string, string>;
}
/** Los que quedaron sin respuesta: si se repiten, van con el mismo número y no se hacen dos veces. */
let unanswered: Array<Asked & { id: string; at: number }> = [];

const isSame = (a: Asked, b: Asked): boolean =>
  a.what === b.what &&
  Object.entries(a.about).every(([key, value]) => (b.about[key] ?? value) === value);

/** Lo que cambia el plano guardado. */
const CHANGES = /\/(?:cambio|equipo|decidir|restaurar)$/;

/** `patience`: cuánto se espera, si lo que se pide demora más que un cambio del plano. */
export async function ask<T>(
  path: string,
  init?: RequestInit,
  patience = PATIENCE_MS,
): Promise<Reply<T>> {
  if (init?.method !== "POST") return patient<T>(path, init, patience);
  const asked = askedIn(path, init.body);
  unanswered = unanswered.filter((item) => Date.now() - item.at < SAME_MS);
  const before = unanswered.find((item) => isSame(item, asked));
  const id = before?.id ?? newId();
  const headers = new Headers(init.headers);
  headers.set("X-Request-Id", id);
  // Si se recarga o se cierra justo ahí, lo que decidió llega igual. El navegador acepta hasta 64 KB.
  const keepalive =
    CHANGES.test(path) && typeof init.body === "string" && init.body.length < 20_000;
  const send = (): Promise<Reply<T>> =>
    patient<T>(path, { ...init, headers, ...(keepalive ? { keepalive } : {}) }, patience);
  const started = Date.now();
  let reply = await send();
  // Una foto no se manda dos veces sola: con mala señal sería peor.
  if (!reply.ok && reply.lost && !hasPhoto(init.body) && Date.now() - started < patience) {
    await new Promise((resolve) => setTimeout(resolve, AGAIN_MS));
    reply = await send();
  }
  // Hecho un cambio, lo que pida después es nuevo aunque lo diga igual.
  if (reply.ok && CHANGES.test(path)) unanswered = [];
  else unanswered = unanswered.filter((item) => item !== before);
  // Una flecha apretada de nuevo es un paso más, no el mismo.
  if (!reply.ok && reply.lost && !path.endsWith("/cambio")) {
    unanswered.push({ ...asked, id, at: Date.now() });
  }
  return reply.ok && reply.repeated && before ? { ...reply, again: true } : reply;
}

const hasPhoto = (body: unknown): boolean =>
  body instanceof FormData && (body.has("photo") || body.has("file"));

/** Lo que se pide, sin lo que cambia solo entre un intento y otro. */
function askedIn(path: string, body: unknown): Asked {
  const about: Record<string, string> = {};
  const note = (key: string, value: unknown): void => {
    const empty = value === null || value === undefined || (Array.isArray(value) && !value.length);
    if (!empty) about[key] = JSON.stringify(value);
  };
  if (body instanceof FormData) {
    const photo = body.get("photo");
    note("answers", body.get("answers"));
    const size = photo instanceof Blob ? photo.size : 0;
    const rest = [body.get("said"), body.get("plan"), size, body.get("where")];
    // Un plano de CAD: cambian el archivo, lo que se lee de él o lo que se corrigió.
    const file = body.get("file");
    if (file instanceof File) {
      const { name, size: bytes, lastModified } = file;
      rest.push(
        name,
        bytes,
        lastModified,
        ...["request", "changes", "name"].map((k) => body.get(k)),
      );
    }
    return { what: `${path} ${JSON.stringify(rest)}`, about };
  }
  if (typeof body !== "string") return { what: path, about };
  const rest = JSON.parse(body) as Record<string, unknown>;
  for (const key of ["selected", "asked"]) note(key, rest[key]);
  for (const key of ["seen", "view", "selected", "asked"]) delete rest[key];
  return { what: `${path} ${JSON.stringify(rest)}`, about };
}

/** `crypto.randomUUID` no existe en el iPad cuando la dirección no es https. */
const newId = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

async function patient<T>(
  path: string,
  init: RequestInit | undefined,
  most: number,
): Promise<Reply<T>> {
  // Una foto con mala señal puede demorar mucho y estar llegando igual: esa no se corta.
  if (init && hasPhoto(init.body)) return answered<T>(path, init);
  const patience = new AbortController();
  const timer = setTimeout(() => patience.abort(), most);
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
  // Hecho, y no hay nada que contar: así contesta lo que se borra.
  if (response.status === 204) return { ok: true, data: {} as T };
  const body = (await response.json().catch(() => null)) as
    (Partial<T> & { error?: { code?: string; message?: string } }) | null;
  // Llegó cortada: no se sabe si quedó guardado.
  if (response.ok && body === null) return { ...failure(OFFLINE), lost: true };
  // Lo que demora contesta con 200 antes de saber cómo termina (lib/imports/slow.ts).
  const late = response.headers.get("x-slow") !== null && body?.error !== undefined;
  if (response.ok && !late) {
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
  about?: readonly string[];
}): FormData {
  const form = new FormData();
  form.set("said", input.said);
  if (input.name) form.set("name", input.name);
  if (input.seen) form.set("seen", input.seen);
  if (input.plan) form.set("plan", input.plan);
  if (input.answers) form.set("answers", input.answers);
  for (const id of input.about ?? []) form.append("about", id);
  if (input.photo) form.set("photo", input.photo, "croquis.jpg");
  return form;
}
