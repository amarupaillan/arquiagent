import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { z } from "zod";

import { orgFileName } from "../../jsonl.ts";
import { publicUrl } from "../sites.ts";
import { type OpenSession, PortalError, type PortalReason } from "./browser.ts";
import { type Brought, crawl, newTrail, type Trail } from "./crawl.ts";
import type { RunLimit } from "./limits.ts";
import { textCarries } from "./leak.ts";
import { readRobots } from "./robots.ts";
import type { AccountState, Vault } from "./vault.ts";

/** Páginas que se abren a lo más, aunque no aparezcan equipos. */
const pagesFor = (limit: number): number => limit * 4 + 10;

export type RunState = "none" | "signing" | "reading" | "limit" | "complete" | "stopped" | "failed";
export type RunWhy = PortalReason | null;

export interface RunView {
  site: string;
  state: RunState;
  why: RunWhy;
  /** Lo que pidió traer esta vez, y lo que lleva. */
  limit: number;
  brought: number;
  opened: number;
  failed: number;
  usedAccount: boolean;
  /** Quedaron páginas por mirar. */
  more: boolean;
  at: string | null;
  items: Brought[];
}

const Stored = z.object({
  state: z.enum(["signing", "reading", "limit", "complete", "stopped", "failed"]),
  why: z.string().nullable(),
  limit: z.number(),
  before: z.number(),
  usedAccount: z.boolean(),
  /** De dónde partió. Si cambia, el recorrido empieza de nuevo. */
  from: z.string(),
  at: z.string(),
  // Lo escribió este mismo programa: se revisa la forma, no cada campo.
  trail: z.custom<Trail>(
    (value) =>
      typeof value === "object" &&
      value !== null &&
      ["products", "lists", "seen", "items"].every((key) =>
        Array.isArray((value as Record<string, unknown>)[key]),
      ),
  ),
});
type Stored = z.infer<typeof Stored>;

export interface Runs {
  view(orgId: string, site: string): Promise<RunView>;
  start(input: {
    /** Las cuentas de quien lo pide. */
    vault: Vault;
    orgId: string;
    site: string;
    limit: RunLimit;
    useAccount: boolean;
    /** Botar lo traído antes y partir de cero. */
    fresh: boolean;
    /** La persona confirmó que la clave es correcta. */
    retry?: boolean;
    /** Lo que se anota justo antes de partir, si es que parte. */
    prepare?: () => Promise<void>;
  }): Promise<{ started: true } | { started: false; busy: string }>;
  stop(orgId: string, site: string): Promise<void>;
  /** Borra lo traído que no se guardó en la librería. */
  forget(orgId: string, site: string): Promise<void>;
}

const SITE = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/;
const PAUSE_MS = 2_000;

export function createRuns({
  dir,
  open,
  pause = () => new Promise((done) => setTimeout(done, PAUSE_MS + Math.random() * PAUSE_MS)),
  now = () => new Date(),
}: {
  dir: string;
  open: OpenSession;
  pause?: () => Promise<void>;
  now?: () => Date;
}): Runs {
  /** Uno a la vez en todo el servidor: cada uno es un navegador. */
  let active: { orgId: string; site: string; stop: AbortController; done: Promise<void> } | null =
    null;
  const isActive = (orgId: string, site: string): boolean =>
    active !== null && active.orgId === orgId && active.site === site;

  const fileOf = (orgId: string, site: string): string => {
    if (!SITE.test(site) || site.includes("..")) throw new Error("sitio inválido");
    return join(dir, "suppliers", orgFileName(orgId).replace(/\.jsonl$/, ""), `${site}.json`);
  };
  const read = async (orgId: string, site: string): Promise<Stored | null> => {
    const text = await readFile(fileOf(orgId, site), "utf8").catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return null;
        throw error;
      },
    );
    if (text === null) return null;
    try {
      return Stored.parse(JSON.parse(text));
    } catch {
      // Es una copia de lo que está en el sitio: se puede traer de nuevo.
      console.error(JSON.stringify({ event: "supplier_run_unreadable" }));
      return null;
    }
  };
  const write = async (orgId: string, site: string, run: Stored): Promise<void> => {
    const file = fileOf(orgId, site);
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    await writeFile(`${file}.next`, JSON.stringify(run), { mode: 0o600 });
    await rename(`${file}.next`, file);
  };

  const work = async (
    {
      vault,
      orgId,
      site,
      limit,
      useAccount,
      fresh,
      prepare,
      retry = false,
    }: Parameters<Runs["start"]>[0],
    signal: AbortSignal,
    ready: () => void,
  ): Promise<void> => {
    await prepare?.();
    const account = useAccount ? await vault.secret(orgId, site) : null;
    const { catalog } = await vault.view(orgId, site);
    const before = await read(orgId, site);
    const from = JSON.stringify([catalog, useAccount]);
    // Lo de antes se queda como estaba hasta que el sitio abra: si falla el ingreso, no se pierde.
    let run: Stored = {
      state: account ? "signing" : "reading",
      why: null,
      limit,
      before: before?.trail.items.length ?? 0,
      usedAccount: account !== null,
      from: before?.from ?? "",
      at: now().toISOString(),
      trail: before?.trail ?? { ...newTrail(new URL(`https://${site}/`)), lists: [] },
    };
    const update = async (change: Partial<Stored>): Promise<void> => {
      const next = { ...run, ...change, at: now().toISOString() };
      // Última revisión: pase lo que pase en una página, la clave no llega al archivo.
      if (account && textCarries(JSON.stringify(next.trail), account.password)) {
        throw new PortalError("failed");
      }
      run = next;
      await write(orgId, site, run);
    };
    let session: Awaited<ReturnType<OpenSession>> | null = null;
    let signedIn = false;
    let last: Partial<Stored>;
    try {
      await update({});
      ready();
      if (useAccount && !account) throw new PortalError("unreadable");
      session = await open({
        site,
        account,
        signal,
        trust: retry,
        onAttempt: () => vault.note(orgId, site, { state: "tried" }).then(() => undefined),
      });
      signedIn = account !== null;
      // Sin comprobar, queda anotado como intento: la próxima vez se pregunta de nuevo.
      if (session.proven) await vault.note(orgId, site, { state: "ok" });
      const start =
        (catalog ? publicUrl(catalog) : null) ?? session.start ?? new URL(`https://${site}/`);
      const left = run.trail.products.length + run.trail.lists.length;
      const items = fresh ? [] : run.trail.items;
      const again = fresh || run.from !== from || left === 0;
      await update({
        state: "reading",
        from,
        before: items.length,
        trail: again
          ? {
              ...newTrail(start),
              items,
              // Lo que ya se trajo no se abre de nuevo.
              seen: [...newTrail(start).seen, ...items.flatMap(seenOf)],
            }
          : run.trail,
      });
      const end = await crawl({
        session,
        site,
        trail: run.trail,
        limit,
        maxPages: pagesFor(limit),
        allowed: robotsOf(session),
        pause,
        signal,
        now,
        save: (trail) => update({ trail }),
      });
      last = { state: end };
    } catch (error) {
      const why: PortalReason = error instanceof PortalError ? error.reason : "failed";
      last = signal.aborted ? { state: "stopped" } : { state: "failed", why };
      if (!signal.aborted && !(error instanceof PortalError)) {
        const name = error instanceof Error ? error.name : "desconocido";
        console.error(JSON.stringify({ event: "supplier_run_failed", name }));
      }
      const states: Partial<Record<PortalReason, AccountState>> = {
        rejected: "rejected",
        code: "code",
        captcha: "captcha",
        // No salió del navegador: se puede probar otra vez.
        exposed: "new",
        no_form: "new",
        elsewhere: "new",
      };
      const state = states[why];
      if (!signal.aborted && account && !signedIn && state)
        // Si no se alcanza a anotar, queda "se intentó": la próxima vez se pregunta.
        await vault.note(orgId, site, { state }).catch(() => undefined);
    }
    // Primero se cierra el navegador: cuando la pantalla vea que terminó, ya se puede partir otra vez.
    await session?.close();
    await update(last);
  };

  return {
    async view(orgId, site) {
      // Se mira antes y después de leer: puede terminar, o partir, justo mientras se lee.
      const was = isActive(orgId, site);
      const run = await read(orgId, site);
      if (!run) return { ...NOTHING, site };
      const going = run.state === "signing" || run.state === "reading";
      const { trail } = run;
      return {
        site,
        // Si el servidor se apagó a medio camino, quedó detenido y se puede seguir.
        state: going && !was && !isActive(orgId, site) ? "stopped" : run.state,
        why: run.why as RunWhy,
        limit: run.limit,
        brought: trail.items.length - run.before,
        opened: trail.opened,
        failed: trail.failed,
        usedAccount: run.usedAccount,
        more: trail.products.length + trail.lists.length > 0,
        at: run.at,
        items: trail.items,
      };
    },
    async start(input) {
      // Sin esperas hasta aquí: de dos pedidos a la vez, uno solo parte.
      if (active) return { started: false, busy: active.orgId === input.orgId ? active.site : "" };
      const stop = new AbortController();
      const mine = {
        orgId: input.orgId,
        site: input.site,
        stop,
        done: Promise.resolve(),
      };
      active = mine;
      let ready = (): void => undefined;
      const started = new Promise<void>((done) => {
        ready = done;
      });
      mine.done = work(input, stop.signal, ready)
        .catch((error: unknown) => {
          const name = error instanceof Error ? error.name : "desconocido";
          console.error(JSON.stringify({ event: "supplier_run_failed", name }));
        })
        .finally(() => {
          if (active === mine) active = null;
          ready();
        });
      // La respuesta ya muestra que partió.
      await started;
      return { started: true };
    },
    async stop(orgId, site) {
      if (!isActive(orgId, site) || !active) return;
      active.stop.abort();
      await active.done;
    },
    async forget(orgId, site) {
      await this.stop(orgId, site);
      await rm(fileOf(orgId, site), { force: true });
    },
  };
}

const NOTHING: Omit<RunView, "site"> = {
  state: "none",
  why: null,
  limit: 0,
  brought: 0,
  opened: 0,
  failed: 0,
  usedAccount: false,
  more: false,
  at: null,
  items: [],
};

const seenOf = (item: Brought): string[] => {
  const url = publicUrl(item.url);
  return url ? newTrail(url).seen : [];
};

/** Cada dirección tiene su propio robots.txt: se lee antes de abrir ahí la primera página. */
function robotsOf(session: {
  text(url: URL): Promise<string | null>;
}): (url: URL) => Promise<boolean> {
  const known = new Map<string, (url: URL) => boolean>();
  return async (url) => {
    let rules = known.get(url.host);
    if (!rules)
      known.set(url.host, (rules = readRobots(await session.text(new URL("/robots.txt", url)))));
    return rules(url);
  };
}
