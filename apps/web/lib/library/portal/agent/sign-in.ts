import { BrowserError, type PortalPage } from "./browser.ts";
import { FILL_CODE, FILL_LOGIN, FILL_USER, type Filled, type Look, LOOK } from "./page-scripts.ts";
import type { Reach, Recipe } from "./recipes.ts";
import type { Secret } from "../vault.ts";

/**
 * `rejected`: el portal no aceptó la clave. `captcha`: pide demostrar que hay una persona, y ahí se para.
 * `moved`: el ingreso está en una dirección que la receta no conoce. `no_form`: no se encontró dónde
 * escribir. `unproven`: se mandó la clave y el portal llevó a otro sitio. `code_missed`: pidió un código y no llegó a tiempo o no sirvió.
 */
export type SignIn =
  "in" | "rejected" | "captcha" | "moved" | "no_form" | "unproven" | "code_missed";

export interface SignInOptions {
  /** Le pide a la persona el código que le llegó. null: no alcanzó. */
  askCode: () => Promise<string | null>;
  /** Se espera justo antes de escribir la clave: si algo se corta después, queda anotado. */
  onAttempt?: () => Promise<void>;
  /** Mientras la clave está en la página, el navegador solo habla con el portal. */
  lock?: (on: boolean) => void;
  /** Más corto en las pruebas. */
  settleMs?: number;
  pollMs?: number;
}

const POLL_MS = 300;
/** Lo que puede tardar en salir algo que una página dejó pendiente al cerrarse. */
const LEAVE_MS = 500;
/** Tantas miradas iguales seguidas quieren decir que la página terminó de moverse. */
const STEADY = 4;
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** Entra al portal. La clave se manda una sola vez: con dos intentos fallidos bloquean cuentas. */
export async function signIn(
  page: PortalPage,
  recipe: Recipe,
  login: Pick<Secret, "user" | "password">,
  reach: Reach,
  { askCode, onAttempt, lock, settleMs = 15_000, pollMs = POLL_MS }: SignInOptions,
): Promise<SignIn> {
  await page.goto(recipe.login);
  let look = await until(page, settleMs, pollMs, (now) => now.password || now.user || now.captcha);
  if (look.captcha) return "captcha";
  if (!look.password && look.user) {
    // Primero el usuario y la clave en el paso siguiente.
    const filled = await page.run<Filled>(FILL_USER, recipe.origins, login.user);
    if (filled !== "sent") return filled === "moved" ? "moved" : "no_form";
    look = await until(page, settleMs, pollMs, (now) => now.password || now.captcha);
    if (look.captcha) return "captcha";
  }
  if (!look.password) return recipe.origins.includes(originOf(look.href)) ? "no_form" : "moved";

  await onAttempt?.();
  lock?.(true);
  const filled = await page.run<Filled>(FILL_LOGIN, recipe.origins, login.user, login.password);
  if (filled !== "sent") return filled === "moved" ? "moved" : "no_form";
  look = await after(page, settleMs, pollMs);
  if (look.code && !look.captcha) {
    const code = await askCode();
    if (code === null) return "code_missed";
    const typed = await page.run<Filled>(FILL_CODE, recipe.origins, code);
    // La clave ya salió: aunque el código pida ir a otra parte, no se puede decir que no se mandó.
    if (typed !== "sent") return typed === "moved" ? "unproven" : "code_missed";
    look = await after(page, settleMs, pollMs);
    if (look.code) return "code_missed";
  }
  if (look.captcha) return "captcha";
  if (look.password) return "rejected";
  if (reach.open(look.href) === null) return "unproven";
  // La página que vio la clave se cierra antes de volver a hablar con otros sitios.
  await page.goto("about:blank");
  await pause(LEAVE_MS);
  lock?.(false);
  return "in";
}

const originOf = (href: string): string => {
  try {
    return new URL(href).origin;
  } catch {
    return "";
  }
};

/** Entre una página y otra no se puede mirar: null. */
const peek = (page: PortalPage): Promise<Look | null> =>
  page.run<Look>(LOOK).catch((error: unknown) => {
    if (error instanceof BrowserError && error.reason === "page") return null;
    throw error;
  });

/** Mira hasta que se cumpla algo, o hasta que se acabe el tiempo. */
async function until(
  page: PortalPage,
  ms: number,
  poll: number,
  enough: (look: Look) => boolean,
): Promise<Look> {
  const end = Date.now() + ms;
  let last: Look | null = null;
  while (Date.now() < end) {
    last = (await peek(page)) ?? last;
    if (last?.ready && enough(last)) return last;
    await pause(poll);
  }
  if (last === null) throw new BrowserError("timeout");
  return last;
}

/**
 * En qué quedó después de mandar el formulario. Mientras siga la misma página con la clave escrita, el
 * portal todavía puede estar contestando: se espera todo el tiempo antes de darla por rechazada.
 */
async function after(page: PortalPage, ms: number, poll: number): Promise<Look> {
  const end = Date.now() + ms;
  let last: Look | null = null;
  let same = 0;
  while (Date.now() < end) {
    await pause(poll);
    const look = await peek(page);
    if (look === null || !look.ready) {
      same = 0;
      continue;
    }
    const steady = last !== null && JSON.stringify(last) === JSON.stringify(look);
    same = steady ? same + 1 : 0;
    last = look;
    const waiting = look.sent && (look.password || look.code);
    if (!waiting && same >= STEADY) return look;
  }
  if (last === null) throw new BrowserError("timeout");
  return last;
}
