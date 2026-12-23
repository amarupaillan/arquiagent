import type { Browser, BrowserContext, Locator, Page as Tab, Route } from "playwright-core";

import type { WebResult } from "../firecrawl.ts";
import type { Page } from "../page.ts";
import { publicUrl, siteOf } from "../sites.ts";
import { pageInside } from "./in-page.ts";
import { openTunnel } from "./tunnel.ts";
import type { Secret } from "./vault.ts";

/**
 * El navegador sin pantalla que abre los sitios de los proveedores. Lo maneja código, no un modelo de
 * IA: una página puede traer instrucciones escondidas, y aquí hay una sesión abierta.
 */
export type PortalReason =
  /** El portal no aceptó el usuario o la clave. */
  | "rejected"
  | "code"
  | "captcha"
  /** La página de ingreso llevó a otra dirección: ahí no se escribe la clave. */
  | "elsewhere"
  | "no_form"
  /** El formulario ponía la clave a la vista en la dirección: no se mandó. */
  | "exposed"
  /** Se mandó la clave y no hay cómo saber si entró. */
  | "unproven"
  /** Pidió ingresar de nuevo a mitad del recorrido. */
  | "signed_out"
  | "no_browser"
  /** La clave guardada ya no se puede abrir: se movió el archivo o falta la llave. */
  | "unreadable"
  | "failed";

export class PortalError extends Error {
  readonly reason: PortalReason;
  constructor(reason: PortalReason) {
    super(reason);
    this.name = "PortalError";
    this.reason = reason;
  }
}

export interface Visit {
  page: Page;
  links: WebResult[];
}
export interface Session {
  open(url: URL): Promise<Visit>;
  /** El texto de un archivo del sitio, como robots.txt. null: no está. Si el sitio falla, lo dice. */
  text(url: URL): Promise<string | null>;
  /** Dónde quedó después de ingresar. */
  readonly start: URL | null;
  close(): Promise<void>;
}
export interface SessionOptions {
  site: string;
  account: (Secret & { login: string }) | null;
  signal?: AbortSignal;
  /** Se espera justo antes de mandar la clave: si algo se corta después, queda anotado. */
  onAttempt?: () => Promise<void>;
}
export type OpenSession = (options: SessionOptions) => Promise<Session>;

/** Un portal de mentira: contesta en vez de internet. */
export type Serve = (request: { url: URL; method: string; body: string; cookie: string }) => {
  status?: number;
  type?: string;
  body: string;
  cookie?: string;
};

type Env = Readonly<Record<string, string | undefined>>;
const OPEN_MS = 30_000;
/** Lo que se espera a que una página termine de armarse. Muchas nunca se quedan quietas. */
const SETTLE_MS = 4_000;
const FIELD_MS = 10_000;
const ANSWER_MS = 15_000;
const POLL_MS = 250;

/** Lo que puede tardar en salir algo que una página dejó pendiente al cerrarse. */
const LEAVE_MS = 500;

const PASSWORD = 'input[type="password"]';
const NOT_SEARCH =
  ':not([type="search"]):not([role="searchbox"]):not([name="q"]):not([name*="search" i]):not([name*="busca" i]):not([id*="search" i]):not([id*="busca" i])';
/** Del más seguro al menos: el buscador de la página también es un campo de texto. */
const USER = [
  'input[autocomplete="username"]',
  ...["user", "usuario", "login", "mail", "correo"].flatMap((word) =>
    ["name", "id"].map(
      (where) =>
        `input[${where}*="${word}" i]:not([type="password"]):not([type="hidden"]):not([type="checkbox"]):not([type="submit"])`,
    ),
  ),
  'input[type="email"]',
  'input[type="text"]',
  "input:not([type])",
].map((selector) => `${selector}${NOT_SEARCH}`);
const CODE =
  'input[autocomplete="one-time-code"], input[name*="otp" i], input[name*="mfa" i], input[name*="verif" i][type="text"], input[name="code" i]';
const CAPTCHA =
  'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], iframe[src*="captcha"]';
const LEAVE = /salir|cerrar sesi[oó]n|log ?out|sign ?out|log ?off|abmelden|déconnexion/i;

/** Lo que cambia mientras hay una clave escrita en la página. */
interface Gate {
  /** Solo se habla con el portal: ni un script ni una redirección pueden llevarse lo escrito. */
  locked: boolean;
  password: string | null;
  exposed: boolean;
}

/** La clave está a la vista en la dirección. */
function carries(url: URL, { password }: Gate): boolean {
  if (!password) return false;
  const values = [...url.searchParams].flat();
  if (password.length < 4) return values.includes(password);
  const plain = (text: string): string => {
    try {
      return decodeURIComponent(text);
    } catch {
      return text;
    }
  };
  return (
    values.some((value) => value.includes(password)) ||
    [url.href, plain(url.href), plain(url.href.replaceAll("+", " "))].some((text) =>
      text.includes(password),
    )
  );
}

/** Abre un navegador nuevo, sin historial ni sesiones guardadas, y lo bota al terminar. */
export function browserSessions({
  env = process.env,
  serve,
  answerMs = ANSWER_MS,
}: { env?: Env; serve?: Serve; answerMs?: number } = {}): OpenSession {
  return async ({ site, account, signal, onAttempt }) => {
    const login = account ? publicUrl(account.login) : null;
    if (account && !login) throw new PortalError("no_form");
    const own = new Set([site, ...(login ? [siteOf(login)] : [])]);
    const gate: Gate = { locked: false, password: account?.password ?? null, exposed: false };
    const isOwn = (url: URL | null): url is URL => url !== null && own.has(siteOf(url));
    const tunnel = await openTunnel({
      // Una redirección no pasa por `guard`: aquí sí. Con un portal de mentira no se sale a internet.
      allows: (host) => !serve && (!gate.locked || isOwn(publicUrl(`https://${host}`))),
    });
    let browser: Browser | null = null;
    const close = async (): Promise<void> => {
      signal?.removeEventListener("abort", close);
      await browser?.close().catch(() => undefined);
      tunnel.close();
    };
    try {
      browser = await startBrowser(env);
      signal?.addEventListener("abort", close);
      signal?.throwIfAborted();
      const context = await browser.newContext({
        acceptDownloads: false,
        // Un "service worker" haría pedidos que `guard` no ve.
        serviceWorkers: "block",
        locale: "es-CL",
        proxy: { server: tunnel.address },
      });
      await context.routeWebSocket(/.*/, (socket) => void socket.close());
      await context.route("**/*", (route) => guard(route, isOwn, gate, context, serve));
      const tab = await context.newPage();
      tab.setDefaultTimeout(OPEN_MS);
      let start: URL | null = null;
      let good: URL | null = null;
      if (account && login) {
        const lock = (): void => {
          gate.locked = true;
          tunnel.cut();
        };
        ({ start, good } = await signIn(tab, login, account, {
          answerMs,
          gate,
          lock,
          isOwn,
          onAttempt,
        }));
        // La página que vio la clave se cierra antes de volver a hablar con otros sitios.
        await tab.goto("about:blank");
        await tab.waitForTimeout(LEAVE_MS);
        gate.locked = false;
      }
      const asks = async (url: URL): Promise<boolean> => {
        const answer = await tab
          .goto(url.href, { waitUntil: "domcontentloaded" })
          .catch(() => null);
        if (!answer?.ok()) return true;
        await settle(tab);
        return shows(tab, PASSWORD);
      };
      return {
        start: start && siteOf(start) === site ? start : null,
        async open(url) {
          const found = await visit(tab, url, gate);
          if (good === null) return found;
          if (await shows(tab, PASSWORD)) {
            // Puede ser una página de registro. La sesión se cerró solo si otra que servía también la pide.
            throw new PortalError((await asks(good)) ? "signed_out" : "failed");
          }
          good = url;
          return found;
        },
        async text(url) {
          const answer = await tab.goto(url.href, { waitUntil: "commit" }).catch(() => null);
          if (!answer || answer.status() >= 500) throw new PortalError("failed");
          return answer.ok() ? await answer.text().catch(() => null) : null;
        },
        close,
      };
    } catch (error) {
      await close();
      if (gate.exposed) throw new PortalError("exposed");
      if (error instanceof PortalError) throw error;
      // El error de Playwright puede traer lo que se escribió: no se registra ni se repite.
      throw new PortalError("failed");
    }
  };
}

async function startBrowser(env: Env): Promise<Browser> {
  const { chromium } = await import("playwright-core");
  try {
    const other = env.ARQUIAGENT_BROWSER_CDP?.trim();
    if (!other) {
      const path = env.ARQUIAGENT_BROWSER_PATH?.trim();
      return await chromium.launch(path ? { executablePath: path } : {});
    }
    // Otro navegador que hable como Chrome, siempre en este mismo computador: por ahí pasa la clave.
    if (!/^(?:127\.0\.0\.1|localhost)$/.test(new URL(other).hostname)) throw new Error("remoto");
    return await chromium.connectOverCDP(other);
  } catch {
    throw new PortalError("no_browser");
  }
}

/** Qué se deja pedir a una página. */
async function guard(
  route: Route,
  isOwn: (url: URL | null) => url is URL,
  gate: Gate,
  context: BrowserContext,
  serve: Serve | undefined,
): Promise<void> {
  const request = route.request();
  const url = publicUrl(request.url());
  const drop = (): Promise<void> => route.abort().catch(() => undefined);
  if (!url || /^(?:image|media|font)$/.test(request.resourceType())) return drop();
  if (carries(url, gate)) {
    gate.exposed ||= gate.locked;
    return drop();
  }
  const reads = /^(?:GET|HEAD|OPTIONS)$/.test(request.method());
  // Mandar datos o cambiar de página, solo dentro del portal. Con la clave escrita, nada a otros sitios.
  if (!isOwn(url) && (gate.locked || !reads || request.isNavigationRequest())) return drop();
  if (!serve) return route.continue().catch(() => undefined);
  const cookie = (await context.cookies(url.href))
    .map(({ name, value }) => `${name}=${value}`)
    .join("; ");
  const answer = serve({ url, method: request.method(), body: request.postData() ?? "", cookie });
  if (answer.cookie) {
    const [name = "", value = ""] = answer.cookie.split("=");
    await context.addCookies([{ name, value, url: url.origin }]);
  }
  await route
    .fulfill({
      status: answer.status ?? 200,
      contentType: answer.type ?? "text/html; charset=utf-8",
      body: answer.body,
    })
    .catch(() => undefined);
}

const seen = (tab: Tab, selector: string): Locator =>
  tab.locator(selector).filter({ visible: true }).first();
const shows = (tab: Tab, selector: string): Promise<boolean> =>
  seen(tab, selector)
    .isVisible()
    .catch(() => false);

const settle = (tab: Tab): Promise<void> =>
  tab.waitForLoadState("networkidle", { timeout: SETTLE_MS }).catch(() => undefined);

/** Ingresa una vez. No insiste: con otra clave mala el portal puede bloquear la cuenta. */
async function signIn(
  tab: Tab,
  login: URL,
  secret: Secret,
  {
    answerMs,
    gate,
    lock,
    isOwn,
    onAttempt,
  }: {
    answerMs: number;
    gate: Gate;
    lock: () => void;
    isOwn: (url: URL | null) => url is URL;
    onAttempt: (() => Promise<void>) | undefined;
  },
): Promise<{ start: URL; good: URL }> {
  const answer = await tab.goto(login.href, { waitUntil: "domcontentloaded" });
  if (!answer?.ok()) throw new PortalError("failed");
  // El formulario puede depender de un programa que todavía no carga.
  await settle(tab);
  const type = async (field: Locator, value: string): Promise<void> => {
    // La dirección se mira justo antes de cada dato, no una vez al principio.
    if (new URL(tab.url()).origin !== login.origin) throw new PortalError("elsewhere");
    const action = await field.evaluate((input) => {
      // `getAttribute`: un campo llamado "action" tapa la propiedad del formulario.
      const path = (input as HTMLInputElement).form?.getAttribute("action");
      return path ? new URL(path, document.baseURI).href : null;
    });
    const to = action === null ? login : publicUrl(action);
    if (!to || siteOf(to) !== siteOf(login)) throw new PortalError("elsewhere");
    await field.fill(value);
  };
  const waitFor = (ready: () => Promise<boolean>): Promise<void> =>
    until(tab, FIELD_MS, ready).then((found) => {
      if (found) return;
      const away = new URL(tab.url()).origin !== login.origin;
      throw new PortalError(away ? "elsewhere" : "no_form");
    });

  await waitFor(async () => (await shows(tab, PASSWORD)) || (await userField(tab)) !== null);
  lock();
  const twoSteps = !(await shows(tab, PASSWORD));
  const user = await userField(tab);
  if (!user) throw new PortalError("no_form");
  await type(user, secret.user);
  if (twoSteps) {
    // Primero el usuario y en la pantalla siguiente la clave.
    await user.press("Enter");
    await waitFor(() => shows(tab, PASSWORD));
  }
  const password = seen(tab, PASSWORD);
  await type(password, secret.password);
  const kept =
    (await password.inputValue()) === secret.password &&
    (twoSteps || (await user.inputValue()) === secret.user);
  if (!kept) throw new PortalError("no_form");

  let status = 200;
  tab.on("response", (response) => {
    if (response.request().isNavigationRequest() && response.frame() === tab.mainFrame()) {
      status = response.status();
    }
  });
  await onAttempt?.();
  // Con el botón del mismo formulario, si tiene. Sin botón, Enter no siempre lo manda.
  const button = formOf(tab)
    .locator('button:not([type="button"]):not([type="reset"]), input[type="submit"]')
    .filter({ visible: true });
  if ((await button.count()) === 1) await button.click();
  else await password.press("Enter");

  let gone = 0;
  const left = await until(tab, answerMs, async () => {
    if (gate.exposed) throw new PortalError("exposed");
    if (await shows(tab, CODE)) throw new PortalError("code");
    const ready = await tab.evaluate(() => document.readyState !== "loading").catch(() => false);
    gone = ready && !(await shows(tab, PASSWORD)) ? gone + 1 : 0;
    // Varias veces seguidas: al cambiar de página hay un momento sin nada.
    return gone >= 3;
  });
  if (!left) throw new PortalError((await asksRobot(tab)) ? "captcha" : "rejected");
  if (status >= 400) throw new PortalError(status < 500 ? "rejected" : "unproven");
  const landed = publicUrl(tab.url());
  if (!isOwn(landed)) throw new PortalError("elsewhere");
  // Solo la ruta: lo que va después del "?" puede traer datos del ingreso.
  const start = new URL(landed.pathname, landed);
  const inside = await tab
    .evaluate(() =>
      [...document.querySelectorAll("a, button")].map((item) => (item.textContent ?? "").trim()),
    )
    .then((texts) => texts.some((text) => text.length < 40 && LEAVE.test(text)));

  // Que no pida la clave no alcanza: también es así la página que dice "clave incorrecta".
  const again = await tab.goto(login.href, { waitUntil: "domcontentloaded" }).catch(() => null);
  await settle(tab);
  const closed =
    again?.ok() === true &&
    !(await shows(tab, PASSWORD)) &&
    !(twoSteps && (await userField(tab)) !== null);
  if (!closed && !inside) throw new PortalError("unproven");
  // Contestó en la misma dirección del ingreso: abrirla de nuevo mostraría el formulario.
  const home = start.href === new URL(login.pathname, login).href ? new URL("/", start) : start;
  return { start: home, good: closed ? login : home };
}

async function until(tab: Tab, ms: number, ready: () => Promise<boolean>): Promise<boolean> {
  for (let waited = 0; waited <= ms; waited += POLL_MS) {
    if (await ready()) return true;
    await tab.waitForTimeout(POLL_MS);
  }
  return false;
}

const formOf = (tab: Tab): Locator => tab.locator("form").filter({ has: tab.locator(PASSWORD) });

/** El campo del usuario: junto a la clave, si ya se ve; si no, en toda la página. */
async function userField(tab: Tab): Promise<Locator | null> {
  const near = formOf(tab);
  const root = (await near.count()) === 1 ? near : tab;
  for (const selector of USER) {
    const field = root.locator(selector).filter({ visible: true }).first();
    if ((await field.count()) > 0) return field;
  }
  return null;
}

/** El sello de una esquina no pide nada: solo cuenta un captcha que haya que resolver. */
const asksRobot = (tab: Tab): Promise<boolean> =>
  tab
    .evaluate(
      (selector) =>
        [...document.querySelectorAll(selector)].some(
          (frame) => frame.checkVisibility() && !frame.closest(".grecaptcha-badge"),
        ),
      CAPTCHA,
    )
    .catch(() => false);

async function visit(tab: Tab, url: URL, gate: Gate): Promise<Visit> {
  try {
    const answer = await tab.goto(url.href, { waitUntil: "domcontentloaded" });
    if (!answer?.ok()) throw new PortalError("failed");
    await settle(tab);
    const { markdown, title, image, links } = await tab.evaluate(pageInside);
    const clean = (raw: string): boolean => {
      const link = publicUrl(raw);
      return link !== null && !carries(link, gate);
    };
    if (!clean(tab.url())) throw new PortalError("failed");
    return {
      page: { markdown, title: title || null, image, url: tab.url() },
      links: links
        .filter((link) => clean(link.url))
        .map(({ url: to, title: text }) => ({ url: to, title: text })),
    };
  } catch (error) {
    throw error instanceof PortalError ? error : new PortalError("failed");
  }
}
