import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { z } from "zod";

import { BROWSER_ARGS } from "../browser.ts";
import { openTunnel } from "../tunnel.ts";
import { BrowserError, type PortalBrowser, type PortalCookie, type PortalPage } from "./browser.ts";

type Env = Readonly<Record<string, string | undefined>>;

const CALL_MS = 45_000;
const START_MS = 20_000;
const LOAD_MS = 40_000;
const POLL_MS = 250;

const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** Node acepta cabeceras al conectar; el tipo del navegador no las conoce. */
type Connect = new (url: string, options?: { headers: Record<string, string> }) => WebSocket;

const Message = z.object({
  id: z.number().optional(),
  result: z.unknown().optional(),
  error: z.unknown().optional(),
});
const Evaluated = z.object({
  result: z.object({ value: z.unknown().optional() }),
  exceptionDetails: z.unknown().optional(),
});
const Cookies = z.object({
  cookies: z.array(
    z.object({
      name: z.string(),
      value: z.string(),
      domain: z.string(),
      path: z.string().default("/"),
      secure: z.boolean().default(false),
    }),
  ),
});

/** Conversación con el navegador. Ningún mensaje suyo se copia a un error ni a un registro. */
class Wire {
  private readonly socket: WebSocket;
  private readonly waiting = new Map<
    number,
    { done: (value: unknown) => void; failed: (error: BrowserError) => void }
  >();
  private next = 1;
  private open = true;

  private constructor(socket: WebSocket) {
    this.socket = socket;
    socket.addEventListener("message", ({ data }) => {
      let raw: unknown;
      try {
        raw = JSON.parse(String(data));
      } catch {
        return;
      }
      const message = Message.safeParse(raw);
      if (!message.success || message.data.id === undefined) return;
      const call = this.waiting.get(message.data.id);
      if (!call) return;
      this.waiting.delete(message.data.id);
      if (message.data.error === undefined) call.done(message.data.result);
      else call.failed(new BrowserError("page"));
    });
    const lost = (): void => {
      this.open = false;
      for (const { failed } of this.waiting.values()) failed(new BrowserError("lost"));
      this.waiting.clear();
    };
    socket.addEventListener("close", lost);
    socket.addEventListener("error", lost);
  }

  static connect(url: string, token: string | null): Promise<Wire> {
    return new Promise((resolve, reject) => {
      const Socket = WebSocket as unknown as Connect;
      const socket = token
        ? new Socket(url, { headers: { Authorization: `Bearer ${token}` } })
        : new Socket(url);
      const failed = (): void => reject(new BrowserError("lost"));
      socket.addEventListener("error", failed, { once: true });
      socket.addEventListener("open", () => resolve(new Wire(socket)), { once: true });
    });
  }

  send(method: string, params: object = {}, sessionId?: string): Promise<unknown> {
    if (!this.open) return Promise.reject(new BrowserError("lost"));
    const id = this.next++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new BrowserError("timeout"));
      }, CALL_MS);
      const end =
        <A>(finish: (value: A) => void) =>
        (value: A): void => {
          clearTimeout(timer);
          finish(value);
        };
      this.waiting.set(id, { done: end(resolve), failed: end(reject) });
      this.socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }

  close(): void {
    this.socket.close();
  }
}

class CdpPage implements PortalPage {
  private readonly wire: Wire;
  private readonly session: string;
  private readonly context: string;

  constructor(wire: Wire, session: string, context: string) {
    this.wire = wire;
    this.session = session;
    this.context = context;
  }

  async goto(url: string): Promise<string> {
    await this.run("function () { window.__leaving = true; }").catch(() => undefined);
    const answer = z
      .object({ errorText: z.string().optional() })
      .safeParse(await this.wire.send("Page.navigate", { url }, this.session));
    // Una descarga también "falla" al abrirse: aquí solo se abren páginas.
    if (!answer.success || answer.data.errorText) throw new BrowserError("page");
    const until = Date.now() + LOAD_MS;
    while (Date.now() < until) {
      const at = await this.run<string | null>(
        "function () { return !window.__leaving && document.readyState === 'complete' ? location.href : null; }",
      ).catch((error: unknown) => {
        // Entre una página y otra no hay dónde preguntar.
        if (error instanceof BrowserError && error.reason === "page") return null;
        throw error;
      });
      if (at !== null) return at;
      await pause(POLL_MS);
    }
    throw new BrowserError("timeout");
  }

  async run<T>(script: string, ...args: readonly unknown[]): Promise<T> {
    const values = args.map((arg) => JSON.stringify(arg)).join(", ");
    const answer = Evaluated.safeParse(
      await this.wire.send(
        "Runtime.evaluate",
        { expression: `(${script})(${values})`, returnByValue: true, awaitPromise: true },
        this.session,
      ),
    );
    if (!answer.success || answer.data.exceptionDetails !== undefined) {
      throw new BrowserError("page");
    }
    return answer.data.result.value as T;
  }

  async cookies(): Promise<PortalCookie[]> {
    const answer = Cookies.safeParse(
      await this.wire.send("Storage.getCookies", { browserContextId: this.context }),
    );
    if (!answer.success) throw new BrowserError("page");
    return answer.data.cookies;
  }
}

const Context = z.object({ browserContextId: z.string() });
const Target = z.object({ targetId: z.string() });
const Session = z.object({ sessionId: z.string() });

class CdpBrowser implements PortalBrowser {
  private readonly wire: Wire;
  private readonly stop: () => Promise<void>;
  readonly only: PortalBrowser["only"];

  constructor(wire: Wire, stop: () => Promise<void>, only: PortalBrowser["only"]) {
    this.wire = wire;
    this.stop = stop;
    this.only = only;
  }

  /** Cada página parte sin cookies: nada queda de una visita para la siguiente. */
  async page(): Promise<PortalPage> {
    const { browserContextId } = Context.parse(await this.wire.send("Target.createBrowserContext"));
    const { targetId } = Target.parse(
      await this.wire.send("Target.createTarget", { url: "about:blank", browserContextId }),
    );
    const { sessionId } = Session.parse(
      await this.wire.send("Target.attachToTarget", { targetId, flatten: true }),
    );
    await this.wire.send("Page.enable", {}, sessionId);
    await this.wire.send("Runtime.enable", {}, sessionId);
    return new CdpPage(this.wire, sessionId, browserContextId);
  }

  async close(): Promise<void> {
    this.wire.close();
    await this.stop();
  }
}

// ── Encender el navegador ──────────────────────────────────────

export type Engine = "obscura" | "chrome";

export interface BrowserSetup {
  engine: Engine;
  /** Programa que se enciende. */
  bin: string;
  /** Solo en las pruebas: un portal de mentira en este mismo computador. */
  localNetwork?: boolean;
}

/** `PORTAL_BROWSER_BIN` es la ruta del programa, y `PORTAL_BROWSER`, cuál es (`obscura` si no se dice). */
export function browserSetup(env: Env = process.env): BrowserSetup | null {
  const bin = env.PORTAL_BROWSER_BIN?.trim();
  if (!bin) return null;
  return { engine: env.PORTAL_BROWSER?.trim() === "chrome" ? "chrome" : "obscura", bin };
}

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = address !== null && typeof address === "object" ? address.port : 0;
      server.close(() => resolve(port));
    });
  });

/**
 * Enciende un navegador para una sola visita, en una carpeta que se borra al cerrar. Se presenta como es:
 * no se usa el modo `--stealth` de Obscura ni se cambia su identidad.
 */
export async function launchBrowser(setup: BrowserSetup): Promise<PortalBrowser> {
  const { engine, bin, localNetwork = false } = setup;
  const port = await freePort();
  const home = await mkdtemp(join(tmpdir(), "portal-"));
  // Obscura exige este código para conectarse: otro programa del computador no entra a la sesión.
  const token = engine === "obscura" ? randomBytes(24).toString("hex") : null;
  // Sale por un túnel que solo llega a internet, y que se cierra a los demás sitios mientras hay una
  // clave escrita. El portal de mentira de las pruebas está en este computador: ahí no hay túnel.
  let allows: ((host: string) => boolean) | null = null;
  const tunnel = localNetwork
    ? null
    : await openTunnel({ allows: (host) => allows === null || allows(host) });
  const only: PortalBrowser["only"] = (next) => {
    allows = next;
    tunnel?.cut();
  };
  const args =
    engine === "obscura"
      ? [
          ...["serve", "--host", "127.0.0.1", "--port", String(port), "--quiet"],
          ...(tunnel ? ["--proxy", tunnel.address] : ["--allow-private-network"]),
        ]
      : [
          ...["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${home}`],
          ...BROWSER_ARGS,
          ...["--no-first-run", "--no-default-browser-check", "--disable-sync", "about:blank"],
          ...(tunnel
            ? [`--proxy-server=${tunnel.address}`, "--proxy-bypass-list=<-loopback>"]
            : []),
          // En un contenedor el proceso es root y Chrome no parte con su caja de arena.
          ...(localNetwork && process.getuid?.() === 0 ? ["--no-sandbox"] : []),
        ];
  // Solo lo mínimo: un navegador que abre páginas ajenas no recibe las claves de la app.
  const child = spawn(bin, args, {
    stdio: "ignore",
    env: {
      NODE_ENV: "production",
      PATH: process.env.PATH ?? "",
      HOME: home,
      TMPDIR: home,
      ...(token ? { OBSCURA_CDP_TOKEN: token } : {}),
    },
  });
  let gone = false;
  const ended = new Promise<void>((resolve) => {
    const over = (): void => {
      gone = true;
      resolve();
    };
    child.once("exit", over);
    child.once("error", over);
  });
  const stop = async (): Promise<void> => {
    await kill(child, ended, () => gone);
    tunnel?.close();
    await rm(home, { recursive: true, force: true, maxRetries: 5 }).catch(() => undefined);
  };
  const until = Date.now() + START_MS;
  while (!gone && Date.now() < until) {
    const url = await addressOf(engine, port);
    const wire = url === null ? null : await Wire.connect(url, token).catch(() => null);
    if (wire) return new CdpBrowser(wire, stop, only);
    await pause(POLL_MS);
  }
  const reason = gone ? "not_installed" : "timeout";
  await stop();
  throw new BrowserError(reason);
}

async function kill(child: ChildProcess, ended: Promise<void>, gone: () => boolean): Promise<void> {
  if (gone()) return;
  child.kill("SIGTERM");
  await Promise.race([ended, pause(3_000)]);
  if (gone()) return;
  child.kill("SIGKILL");
  await Promise.race([ended, pause(3_000)]);
}

/** Obscura tiene una dirección fija; Chrome inventa una cada vez y hay que preguntársela. */
async function addressOf(engine: Engine, port: number): Promise<string | null> {
  if (engine === "obscura") return `ws://127.0.0.1:${port}/devtools/browser`;
  try {
    const response = await fetch(`http://127.0.0.1:${port}/json/version`);
    const { webSocketDebuggerUrl } = z
      .object({ webSocketDebuggerUrl: z.string() })
      .parse(await response.json());
    return webSocketDebuggerUrl;
  } catch {
    return null;
  }
}
