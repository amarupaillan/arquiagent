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
  /** El texto de un archivo del sitio, como robots.txt. null: no está. */
  text(url: URL): Promise<string | null>;
  /** Dónde quedó después de ingresar. */
  readonly start: URL | null;
  close(): Promise<void>;
}
export interface SessionOptions {
  site: string;
  account: (Secret & { login: string }) | null;
  signal?: AbortSignal;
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

const PASSWORD = 'input[type="password"]';
const USER =
  'input[autocomplete="username"], input[type="email"], input[name*="user" i], input[name*="login" i], input[name*="mail" i], input[id*="user" i], input[id*="mail" i], input[type="text"]';
const CODE =
  'input[autocomplete="one-time-code"], input[name*="otp" i], input[name*="mfa" i], input[name*="verif" i][type="text"], input[name="code" i]';
const CAPTCHA =
  'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], iframe[src*="captcha"]';

/** Abre un navegador nuevo, sin historial ni sesiones guardadas, y lo bota al terminar. */
export function browserSessions({
  env = process.env,
  serve,
  answerMs = ANSWER_MS,
}: { env?: Env; serve?: Serve; answerMs?: number } = {}): OpenSession {
  return async ({ site, account, signal }) => {
    const login = account ? publicUrl(account.login) : null;
    if (account && !login) throw new PortalError("no_form");
    const own = new Set([site, ...(login ? [siteOf(login)] : [])]);
    const tunnel = serve ? null : await openTunnel();
    let browser: Browser | null = null;
    const close = async (): Promise<void> => {
      signal?.removeEventListener("abort", close);
      await browser?.close().catch(() => undefined);
      tunnel?.close();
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
        ...(tunnel ? { proxy: { server: tunnel.address } } : {}),
      });
      await context.routeWebSocket(/.*/, (socket) => void socket.close());
      await context.route("**/*", (route) => guard(route, own, context, serve));
      const tab = await context.newPage();
      tab.setDefaultTimeout(OPEN_MS);
      if (account && login) await signIn(tab, login, account, answerMs);
      let landed = account ? publicUrl(tab.url()) : null;
      // Contestó en la misma dirección del ingreso: abrirla de nuevo mostraría el formulario.
      if (landed && landed.href === login?.href) landed = new URL("/", landed);
      return {
        start: landed && siteOf(landed) === site ? landed : null,
        open: (url) => visit(tab, url, account !== null),
        text: async (url) => {
          const answer = await tab.goto(url.href, { waitUntil: "commit" }).catch(() => null);
          return answer?.ok() ? await answer.text().catch(() => null) : null;
        },
        close,
      };
    } catch (error) {
      await close();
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
  own: ReadonlySet<string>,
  context: BrowserContext,
  serve: Serve | undefined,
): Promise<void> {
  const request = route.request();
  const url = publicUrl(request.url());
  const heavy = /^(?:image|media|font)$/.test(request.resourceType());
  const mine = url !== null && own.has(siteOf(url));
  const reads = /^(?:GET|HEAD|OPTIONS)$/.test(request.method());
  const moves = request.isNavigationRequest();
  // Mandar datos o cambiar de página, solo dentro del portal. Lo demás no se entera de lo que se escribe.
  if (!url || heavy || (!mine && (!reads || moves))) return route.abort().catch(() => undefined);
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

/** Ingresa una vez. No insiste: con otra clave mala el portal puede bloquear la cuenta. */
async function signIn(tab: Tab, login: URL, secret: Secret, answerMs: number): Promise<void> {
  const answer = await tab.goto(login.href, { waitUntil: "domcontentloaded" });
  if (!answer?.ok()) throw new PortalError("failed");
  const type = async (field: Locator, value: string): Promise<void> => {
    // La dirección se mira justo antes de cada dato, no una vez al principio.
    if (new URL(tab.url()).origin !== login.origin) throw new PortalError("elsewhere");
    const target = await field.evaluate((input) => {
      const form = input instanceof HTMLInputElement ? input.form : null;
      return form?.getAttribute("action") ? form.action : null;
    });
    const to = target === null ? login : publicUrl(target);
    if (!to || siteOf(to) !== siteOf(login)) throw new PortalError("elsewhere");
    await field.fill(value);
  };
  const appears = (selector: string): Promise<void> =>
    seen(tab, selector)
      .waitFor({ timeout: FIELD_MS })
      .catch(() => {
        const away = new URL(tab.url()).origin !== login.origin;
        throw new PortalError(away ? "elsewhere" : "no_form");
      });

  await appears(`${PASSWORD}, ${USER}`);
  await appears(USER);
  await type(seen(tab, USER), secret.user);
  if (!(await shows(tab, PASSWORD))) {
    // Primero el usuario y en la pantalla siguiente la clave.
    await seen(tab, USER).press("Enter");
    await appears(PASSWORD);
  }
  await type(seen(tab, PASSWORD), secret.password);
  let status = 200;
  tab.on("response", (response) => {
    if (response.request().isNavigationRequest() && response.frame() === tab.mainFrame()) {
      status = response.status();
    }
  });
  // Con el botón del mismo formulario, si tiene. Sin botón, Enter no siempre lo manda.
  const button = tab
    .locator("form")
    .filter({ has: tab.locator(PASSWORD) })
    .locator('button:not([type="button"]):not([type="reset"]), input[type="submit"]')
    .filter({ visible: true });
  if ((await button.count()) === 1) await button.click();
  else await seen(tab, PASSWORD).press("Enter");

  let gone = 0;
  for (let waited = 0; waited < answerMs; waited += POLL_MS) {
    await tab.waitForTimeout(POLL_MS);
    if (await shows(tab, CODE)) throw new PortalError("code");
    const ready = await tab.evaluate(() => document.readyState !== "loading").catch(() => false);
    gone = ready && !(await shows(tab, PASSWORD)) ? gone + 1 : 0;
    // Dos veces seguidas: al cambiar de página hay un momento sin nada.
    if (gone >= 3) {
      if (status >= 400) throw new PortalError(status < 500 ? "rejected" : "failed");
      return;
    }
  }
  throw new PortalError((await shows(tab, CAPTCHA)) ? "captcha" : "rejected");
}

async function visit(tab: Tab, url: URL, signedIn: boolean): Promise<Visit> {
  try {
    const answer = await tab.goto(url.href, { waitUntil: "domcontentloaded" });
    if (!answer?.ok()) throw new PortalError("failed");
    await tab.waitForLoadState("networkidle", { timeout: SETTLE_MS }).catch(() => undefined);
    if (signedIn && (await shows(tab, PASSWORD))) throw new PortalError("signed_out");
    const { markdown, title, image, links } = await tab.evaluate(pageInside);
    return {
      page: { markdown, title: title || null, image, url: tab.url() },
      links: links.map((link) => ({ url: link.url, title: link.title })),
    };
  } catch (error) {
    throw error instanceof PortalError ? error : new PortalError("failed");
  }
}
