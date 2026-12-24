import type { Browser, BrowserContext, Locator, Page as Tab, Route } from "playwright-core";

import type { WebResult } from "../firecrawl.ts";
import type { Page } from "../page.ts";
import { publicUrl, siteOf } from "../sites.ts";
import { pageInside } from "./in-page.ts";
import { scrub, urlCarries } from "./leak.ts";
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
  /** Se comprobó que la clave sirvió. */
  readonly proven: boolean;
  close(): Promise<void>;
}
export interface SessionOptions {
  site: string;
  account: (Secret & { login: string }) | null;
  signal?: AbortSignal;
  /** Se espera justo antes de mandar la clave: si algo se corta después, queda anotado. */
  onAttempt?: () => Promise<void>;
  /** La persona dice que la clave es correcta: seguir aunque no se pueda comprobar que entró. */
  trust?: boolean;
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

/** Un menú puede aparecer un poco después que la página. */
const LEAVE_LOOK_MS = 2_500;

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
const ENTER =
  /ingresar|entrar|iniciar|acceder|continuar|siguiente|log ?in|sign ?in|continue|next|submit|anmelden|connexion/i;

/** Lo que cambia mientras hay una clave escrita en la página. */
interface Gate {
  /** Solo se habla con el portal: ni un script ni una redirección pueden llevarse lo escrito. */
  locked: boolean;
  password: string | null;
  /** La página quiso poner la clave en una dirección. No se dejó. */
  exposed: boolean;
  /** Lo que salió desde que se apretó el botón: nada, algún pedido, o datos. */
  sent: "nothing" | "asked" | "data";
}
const carries = (url: URL, { password }: Gate): boolean =>
  password !== null && urlCarries(url, password);

/** Abre un navegador nuevo, sin historial ni sesiones guardadas, y lo bota al terminar. */
export function browserSessions({
  env = process.env,
  serve,
  answerMs = ANSWER_MS,
}: { env?: Env; serve?: Serve; answerMs?: number } = {}): OpenSession {
  return async ({ site, account, signal, onAttempt, trust = false }) => {
    const login = account ? publicUrl(account.login) : null;
    if (account && !login) throw new PortalError("no_form");
    const own = new Set([site, ...(login ? [siteOf(login)] : [])]);
    const gate: Gate = {
      locked: false,
      password: account?.password ?? null,
      exposed: false,
      sent: "nothing",
    };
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
      // Hablan por su cuenta, sin pasar por el túnel.
      await context.addInitScript(() => {
        for (const name of ["RTCPeerConnection", "webkitRTCPeerConnection", "WebTransport"]) {
          Object.defineProperty(globalThis, name, { value: undefined });
        }
      });
      await context.routeWebSocket(/.*/, (socket) => void socket.close());
      await context.route("**/*", (route) => guard(route, isOwn, gate, context, serve));
      const tab = await context.newPage();
      tab.setDefaultTimeout(OPEN_MS);
      let start: URL | null = null;
      let good: URL | null = null;
      let proven = false;
      if (account && login) {
        const within = await signIn(tab, login, account, {
          answerMs,
          gate,
          tunnel,
          isOwn,
          onAttempt,
        });
        ({ start } = within);
        proven = await isInside(tab, login, within);
        if (!proven && !trust) throw new PortalError("unproven");
        good = within.leaves ? start : proven ? login : start;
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
        proven,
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
      // Si también salieron datos, la clave pudo ir ahí: no se puede decir que no se mandó.
      if (gate.exposed) throw new PortalError(gate.sent === "data" ? "unproven" : "exposed");
      if (error instanceof PortalError) throw error;
      // El error de Playwright puede traer lo que se escribió: no se registra ni se repite.
      throw new PortalError("failed");
    }
  };
}

/**
 * Nada de UDP directo: por ahí una página llegaría a la red de la oficina, o sacaría datos sin pasar por
 * el túnel. Son dos nombres para lo mismo: el primero lo lee Chrome completo; el segundo, headless-shell.
 */
export const BROWSER_ARGS = [
  "--webrtc-ip-handling-policy=disable_non_proxied_udp",
  "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
  "--disable-quic",
];

async function startBrowser(env: Env): Promise<Browser> {
  const { chromium } = await import("playwright-core");
  try {
    const other = env.ARQUIAGENT_BROWSER_CDP?.trim();
    if (!other) {
      const path = env.ARQUIAGENT_BROWSER_PATH?.trim();
      return await chromium.launch({
        args: BROWSER_ARGS,
        ...(path ? { executablePath: path } : {}),
      });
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
  const type = request.resourceType();
  // Con una cuenta, de otros sitios solo entran los programas y estilos que arman la página, y nada
  // mientras la clave está escrita. Mandar datos o cambiar de página, solo dentro del portal.
  const builds = type === "script" || type === "stylesheet";
  const outside = gate.password === null ? !request.isNavigationRequest() : builds && !gate.locked;
  if (!isOwn(url) && !(reads && outside)) return drop();
  if (gate.locked && !reads) gate.sent = "data";
  else if (gate.locked && !builds && gate.sent === "nothing") gate.sent = "asked";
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
    tunnel,
    isOwn,
    onAttempt,
  }: {
    answerMs: number;
    gate: Gate;
    tunnel: { cut: () => void };
    isOwn: (url: URL | null) => url is URL;
    onAttempt: (() => Promise<void>) | undefined;
  },
): Promise<Entry> {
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
  gate.locked = true;
  tunnel.cut();
  await type(password, secret.password);
  // El usuario puede quedar con otra forma: hay páginas que le ponen puntos o mayúsculas.
  const kept =
    (await password.inputValue()) === secret.password &&
    (twoSteps || (await user.inputValue()).trim() !== "");
  if (!kept) throw new PortalError("no_form");

  let status = 200;
  tab.on("response", (response) => {
    if (response.request().isNavigationRequest() && response.frame() === tab.mainFrame()) {
      status = response.status();
    }
  });
  await onAttempt?.();
  gate.sent = "nothing";
  // Con el botón del mismo formulario, si tiene. Sin botón, Enter no siempre lo manda.
  const button = formOf(tab)
    .locator('button:not([type="button"]):not([type="reset"]), input[type="submit"]')
    .filter({ visible: true });
  const named = tab.getByRole("button", { name: ENTER }).filter({ visible: true });
  if ((await button.count()) === 1) await button.click();
  else if ((await formOf(tab).count()) === 0 && (await named.count()) > 0) {
    await named.first().click();
  } else await password.press("Enter");

  let gone = 0;
  const left = await until(tab, answerMs, async () => {
    if (gate.exposed) throw new PortalError("exposed");
    if (await shows(tab, CODE)) throw new PortalError("code");
    const ready = await tab.evaluate(() => document.readyState !== "loading").catch(() => false);
    gone = ready && !(await shows(tab, PASSWORD)) ? gone + 1 : 0;
    // Varias veces seguidas: al cambiar de página hay un momento sin nada.
    return gone >= 3;
  });
  if (!left) {
    if (await asksRobot(tab)) throw new PortalError("captcha");
    // Rechazada, solo si de verdad se mandó.
    const reasons = { nothing: "no_form", asked: "unproven", data: "rejected" } as const;
    throw new PortalError(reasons[gate.sent]);
  }
  if (status >= 400) throw new PortalError(status < 500 ? "rejected" : "unproven");
  const landed = publicUrl(tab.url());
  if (!isOwn(landed)) throw new PortalError("unproven");
  const leaves = await until(tab, LEAVE_LOOK_MS, () => showsLeave(tab));
  // Solo la ruta: lo que va después del "?" puede traer datos del ingreso.
  const path = new URL(landed.pathname, landed);
  // Contestó en la misma dirección del ingreso: abrirla de nuevo mostraría el formulario.
  const same = path.href === new URL(login.pathname, login).href;
  const start = same || carries(path, gate) ? new URL("/", landed) : path;

  // La página que vio la clave se cierra antes de volver a hablar con otros sitios.
  await tab.goto("about:blank");
  await tab.waitForTimeout(LEAVE_MS);
  gate.locked = false;
  return { start, leaves, twoSteps };
}

interface Entry {
  start: URL;
  /** Al ingresar se vio un botón para salir. */
  leaves: boolean;
  twoSteps: boolean;
}

/**
 * Que ya no pida la clave no alcanza: también es así la página que dice "clave incorrecta". Se ve un
 * botón para salir, o la página de ingreso, abierta de nuevo, ya no pide nada.
 */
async function isInside(tab: Tab, login: URL, { leaves, twoSteps }: Entry): Promise<boolean> {
  if (leaves) return true;
  const answer = await tab.goto(login.href, { waitUntil: "domcontentloaded" }).catch(() => null);
  if (!answer?.ok()) return false;
  await settle(tab);
  if (await showsLeave(tab)) return true;
  // El formulario puede demorar en dibujarse, y una página en blanco no prueba nada.
  const asks = await until(
    tab,
    LEAVE_LOOK_MS,
    async () => (await shows(tab, PASSWORD)) || (twoSteps && (await userField(tab)) !== null),
  );
  const text = await tab.evaluate(() => document.body.innerText.trim()).catch(() => "");
  return !asks && text !== "";
}

/** Un botón o enlace para cerrar la sesión, que se vea. Muchas plantillas traen uno escondido. */
const showsLeave = (tab: Tab): Promise<boolean> =>
  tab
    .evaluate(() => {
      const leave =
        /\bsalir\b|cerrar sesi[oó]n|log ?-?out|sign ?-?out|log ?-?off|abmelden|d[eé]connexion|d[eé]connecter/i;
      const controls = 'a, button, [role="button"], input[type="submit"], input[type="button"]';
      return [...document.querySelectorAll<HTMLElement>(controls)].some((item) => {
        if (!item.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
          return false;
        const says = [
          item.innerText,
          item instanceof HTMLInputElement ? item.value : "",
          item.getAttribute("aria-label"),
          item.title,
          item instanceof HTMLAnchorElement ? item.pathname : "",
        ];
        return says.some((text) => text && text.length < 60 && leave.test(text));
      });
    })
    .catch(() => false);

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
    const { password } = gate;
    const text = (raw: string): string => (password === null ? raw : scrub(raw, password));
    return {
      page: {
        markdown: text(markdown),
        title: text(title) || null,
        image: image && clean(image) ? image : null,
        url: tab.url(),
      },
      links: links
        .filter((link) => clean(link.url))
        .map(({ url: to, title: said }) => ({ url: to, title: text(said) })),
    };
  } catch (error) {
    throw error instanceof PortalError ? error : new PortalError("failed");
  }
}
