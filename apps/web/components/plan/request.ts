/** Pedidos de la pantalla al servidor, con los errores ya en palabras simples. */

export type Reply<T> = { ok: true; data: T } | { ok: false; message: string };

const OFFLINE = "No hay conexión con el computador. Revise el wifi y vuelva a intentarlo.";
const UNEXPECTED = "Algo falló. Vuelva a intentarlo.";

export async function ask<T>(path: string, init?: RequestInit): Promise<Reply<T>> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    return { ok: false, message: OFFLINE };
  }
  if (response.redirected && new URL(response.url).pathname === "/ingresar") {
    const next = `${window.location.pathname}${window.location.search}`;
    // Recarga completa a propósito: con la sesión vencida no sirve nada de lo que hay en memoria.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`/ingresar?next=${encodeURIComponent(next)}`);
    return { ok: false, message: "Su sesión venció." };
  }
  const body = (await response.json().catch(() => null)) as {
    error?: { message?: string };
  } | null;
  if (!response.ok) return { ok: false, message: body?.error?.message ?? UNEXPECTED };
  return { ok: true, data: body as T };
}

export function messageForm(input: { said: string; photo: Blob | null; name?: string }): FormData {
  const form = new FormData();
  form.set("said", input.said);
  if (input.name) form.set("name", input.name);
  if (input.photo) form.set("photo", input.photo, "croquis.jpg");
  return form;
}
