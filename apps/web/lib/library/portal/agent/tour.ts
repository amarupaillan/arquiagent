import "server-only";

import type { Member } from "../../../auth/session";
import { PlanError } from "../../../plans/errors";
import type { Db } from "../../../plans/store";
import { broughtFor, keepFile, type Kept, productOfPage } from "../../intake/keep";
import { type Found, unpack } from "../../intake/unpack";
import { kindOf, plain } from "../../kinds";
import { FORMATS, type Format3d } from "../../page";
import { isProductPath } from "../../suppliers";
import { keyOf } from "../crawl";
import { readRobots } from "../robots";
import { type Equipment, equipmentOn } from "./equipment";
import { CATALOG, decoded, fileOf, linkUse, SECTION, visit } from "./gather";
import { LOOK, type Look, type Snapshot } from "./page-scripts";
import { BrowserError, type PortalPage } from "./browser";
import type { Reach, Recipe } from "./recipes";

interface Stop {
  url: string;
  score: number;
  depth: number;
}
export interface TourItem {
  id: string;
  name: string;
  models: number;
  /** La maqueta lo abre. */
  ready: boolean;
  sheets: number;
  photos: number;
}
/** Todo lo que hace falta para seguir donde quedó. */
export interface Tour {
  queue: Stop[];
  seen: string[];
  items: TourItem[];
  /** Lo que no se pudo traer, y por qué: se baja a mano. */
  problems: Array<{ title: string; why: string; url: string }>;
  opened: number;
  /** Quién dio el permiso y cuándo. */
  permission: string;
  at: string;
}

export const newTour = (start: readonly string[], permission: string): Tour => ({
  queue: start.map((url) => ({ url, score: 100, depth: 0 })),
  seen: start.map((url) => keyOf(new URL(url))),
  items: [],
  problems: [],
  opened: 0,
  permission,
  at: new Date().toISOString(),
});

export interface TourLimits {
  /** Páginas por visita. Después se sigue en otra: así una cuenta no hace miles de pedidos seguidos. */
  maxPages?: number;
  restMs?: number;
}
export const MAX_PAGES = 250;
const REST_MS = 2_000;
const MAX_DEPTH = 7;
const MAX_QUEUE = 3_000;
const MAX_PROBLEMS = 300;
const MAX_SKIPPED = 100;
const NOT_OPENED = "No lo abrí: por su nombre no se sabe si solo muestra algo. Mírelo a mano.";
/** Tantas fallas seguidas quieren decir que el portal se cayó, o que no quiere seguir. */
const IN_ROW = 4;

const PAGE_FILE = /\.(?:pdf|zip|docx?|xlsx?|pptx?|csv|xml|json|jpe?g|png|webp|gif|svg|mp4|dxf)$/i;
/** Así contesta un sitio que está frenando a un programa. */
const REFUSED =
  /^\s*(?:\d{3}\s*[-–:|]?\s*)?(?:access denied|forbidden|too many requests|request blocked|attention required|just a moment|acceso denegado|demasiadas solicitudes)\b|^\s*(?:403|429)\b/i;

const stop = (code: string, message: string): PlanError => new PlanError(409, code, message);
const LEAK = "LEAK";
/** Paró por algo de esa página. Que falle la base o se corte la red no cuenta: se abre otra vez. */
const isItsFault = (error: unknown): boolean =>
  error instanceof BrowserError ||
  (error instanceof PlanError && ["REFUSED", "CAPTCHA", "SIGNED_OUT", LEAK].includes(error.code));
const WHY: Readonly<Record<string, string>> = {
  REFUSED: "El portal no dejó seguir en esta página. Mírela a mano.",
  CAPTCHA: "Pide demostrar que hay una persona. Mírela a mano.",
  SIGNED_OUT: "Aquí el portal pidió la clave otra vez. Mírela a mano.",
  [LEAK]: "Mostraba su clave, así que no guardé nada de ella.",
};
const whyLeft = (error: unknown): string =>
  (error instanceof PlanError ? WHY[error.code] : undefined) ??
  "El navegador se cerró al abrirla. Mírela a mano.";
export const STOPPED = "STOPPED";
export const isStopped = (error: unknown): boolean =>
  error instanceof PlanError && error.code === STOPPED;

/**
 * Recorre el portal entero con la sesión abierta y guarda cada equipo apenas lo encuentra. `save` anota
 * cada página terminada: un corte repite a lo más una, y lo ya bajado de ella no se baja otra vez.
 * Contesta si quedó algo por mirar.
 */
export async function tour(
  { db, member }: { db: Db; member: Member },
  {
    page,
    recipe,
    reach,
    download,
    robots,
    signal,
    leaks,
    save,
  }: {
    page: PortalPage;
    recipe: Recipe;
    reach: Reach;
    download: (url: string) => Promise<Uint8Array | null>;
    robots: (url: URL) => Promise<string | null>;
    signal: AbortSignal;
    /** Un texto que trae la clave de la cuenta: no se guarda ni se abre. */
    leaks: (text: string) => boolean;
    save: (now: Tour) => Promise<void>;
  },
  now: Tour,
  { maxPages = MAX_PAGES, restMs = REST_MS }: TourLimits = {},
): Promise<{ more: boolean }> {
  const seen = new Set(now.seen);
  const rules = new Map<string, (url: URL) => boolean>();
  const allowed = async (url: URL): Promise<boolean> => {
    let rule = rules.get(url.host);
    if (!rule) rules.set(url.host, (rule = readRobots(await robots(new URL("/robots.txt", url)))));
    return rule(url);
  };
  const halted = (): void => {
    if (signal.aborted) throw stop(STOPPED, "Quedó detenido.");
  };
  const problem = (title: string, why: string, url: string): void => {
    if (now.problems.length >= MAX_PROBLEMS || now.problems.some((one) => one.url === url)) return;
    now.problems.push({ title, why, url });
  };
  /** Un botón se cuenta una vez aunque salga en cada página, y sin llenar la lista. */
  const skipped = (text: string, url: string): void => {
    const name = text.replace(/\s+/g, " ").trim().slice(0, 80);
    const title = name === "" || leaks(name) ? "Enlace sin nombre" : `«${name}»`;
    const said = now.problems.filter(({ why }) => why === NOT_OPENED);
    if (said.length >= MAX_SKIPPED || said.some((one) => one.title === title)) return;
    problem(title, NOT_OPENED, url);
  };
  let badFiles = 0;
  const bring = async (raw: string): Promise<Uint8Array | string> => {
    halted();
    if (!(await allowed(new URL(raw)))) return "El sitio pide no bajarlo con un programa.";
    await rest(restMs / 2, signal);
    const bytes = await download(raw);
    halted();
    if (bytes !== null) {
      badFiles = 0;
      return bytes;
    }
    badFiles += 1;
    if (badFiles >= IN_ROW + 1) {
      throw stop("REFUSED", "El portal dejó de entregar archivos. Me detuve para no insistir.");
    }
    return "No bajó, o pesa más de 50 MB.";
  };

  let pages = 0;
  let badPages = 0;
  while (now.queue.length > 0 && pages < maxPages) {
    halted();
    now.queue.sort((a, b) => b.score - a.score);
    const [next] = now.queue;
    if (!next) break;
    const url = reach.open(next.url);
    if (url && (await allowed(url))) {
      if (pages > 0) await rest(restMs, signal);
      halted();
      pages += 1;
      try {
        await look(url, next.depth);
      } catch (error) {
        // Lo que la detuvo volvería a pasar en la misma página, y cada intento entra con la cuenta real.
        if (!signal.aborted && isItsFault(error)) {
          problem("Página del portal", whyLeft(error), next.url);
          await done(next);
        }
        throw error;
      }
      now.opened += 1;
    }
    await done(next);
  }
  return { more: now.queue.length > 0 };

  async function look(url: URL, depth: number): Promise<void> {
    const shot = await visit(page, url, reach);
    halted();
    await check(page, shot, recipe);
    if (!shot) {
      badPages += 1;
      if (badPages < IN_ROW) return;
      throw stop("PORTAL", "El portal dejó de contestar. Pruebe a seguir en un rato.");
    }
    badPages = 0;
    const items = equipmentOn(shot, reach);
    // Antes de guardar nada de esta página.
    if (leaks(JSON.stringify([shot.href, items]))) {
      throw stop(
        LEAK,
        "El portal mostró su clave en una página. Paré, y de esa página no guardé nada.",
      );
    }
    seen.add(keyOf(new URL(shot.href)));
    follow(shot, depth);
    for (const item of items) await keepItem(item);
  }

  async function done(stopped: Stop): Promise<void> {
    now.queue = now.queue.filter((one) => one !== stopped);
    now.seen = [...seen];
    now.at = new Date().toISOString();
    await save(now);
  }

  function follow(shot: Snapshot, depth: number): void {
    if (depth >= MAX_DEPTH) return;
    for (const link of shot.links) {
      const url = reach.open(link.href, shot.href);
      if (!url || PAGE_FILE.test(url.pathname) || fileOf(link, url)) continue;
      const key = keyOf(url);
      if (seen.has(key) || now.queue.length >= MAX_QUEUE) continue;
      const words = plain(`${link.text} ${decoded(url)}`);
      if (leaks(url.href)) continue;
      const use = linkUse(link, url);
      if (use !== "open") {
        if (use === "skip") skipped(link.text, url.href);
        continue;
      }
      const score =
        (isProductPath(url) === true ? 8 : 0) +
        (kindOf(words) !== null ? 6 : 0) +
        (SECTION.test(words) ? 5 : 0) +
        (CATALOG.test(words) ? 4 : 0);
      seen.add(key);
      now.queue.push({ url: url.href, score: score - depth * 0.25, depth: depth + 1 });
    }
  }

  async function keepItem(item: Equipment): Promise<void> {
    const { needs, ...rest } = item;
    const product = await productOfPage(
      db,
      member,
      {
        ...rest,
        // Un requisito que la página contradice no se guarda: no se sabe cuál es.
        needs: needs.flatMap(({ type, spec, source }) =>
          spec === null ? [] : [{ type, spec, source: `${item.page} · ${source}` }],
        ),
      },
      recipe.brand,
    );
    const before = await broughtFor(db, member, product.id);
    const had = [...before.values()];
    const count: TourItem = {
      id: product.id,
      name: product.name,
      models: had.filter(({ kind }) => kind === "model").length,
      ready: had.some(({ ready }) => ready) || product.model3d?.ready === true,
      sheets: had.filter(({ kind }) => kind === "datasheet").length,
      photos: had.filter(({ kind }) => kind === "photo").length,
    };
    const at = now.items.findIndex(({ id }) => id === product.id);
    if (at >= 0) now.items[at] = count;
    else now.items.push(count);

    const keep = async (bytes: Uint8Array, url: string, path: string): Promise<Kept | string> => {
      try {
        return await keepFile(
          db,
          member,
          bytes,
          { target: { product: product.id }, permission: now.permission, path },
          { from: { page: item.page, url } },
        );
      } catch (error) {
        if (error instanceof PlanError && error.code === "FILE") return error.message;
        throw error;
      }
    };

    // El primero que la maqueta abre basta. Si ninguno, queda uno guardado para pedirlo de otra forma.
    for (const { url, format } of item.models) {
      if (count.ready) break;
      if (count.models > 0 && !OPENS.has(format)) break;
      if (before.has(url)) continue;
      const bytes = await bring(url);
      if (typeof bytes === "string") {
        problem(`${item.title} (${format.toUpperCase()})`, bytes, url);
        continue;
      }
      for (const [path, open] of await insideOf(bytes, nameIn(url, format))) {
        const kept = await keep(await open(), url, path);
        if (typeof kept === "string") problem(`${item.title} (${format.toUpperCase()})`, kept, url);
        else {
          count.models += kept.repeated ? 0 : 1;
          count.ready ||= kept.ready;
          if (kept.note) problem(item.title, kept.note, url);
          if (kept.ready) break;
        }
      }
    }
    for (const [urls, kind] of [
      [item.sheets, "sheets"],
      [item.photos, "photos"],
    ] as const) {
      for (const url of urls) {
        if (before.has(url)) continue;
        const bytes = await bring(url);
        const kept = typeof bytes === "string" ? bytes : await keep(bytes, url, nameIn(url));
        const what = kind === "sheets" ? "ficha" : "foto";
        if (typeof kept === "string") problem(`${item.title} (${what})`, kept, url);
        else if (!kept.repeated) count[kind] += 1;
      }
    }
  }
}

/** Lo que la maqueta puede abrir, o que hay que abrir para saberlo. */
const OPENS: ReadonlySet<Format3d> = new Set(["glb", "step", "fbx", "obj", "zip"]);

const nameIn = (url: string, format?: Format3d): string => {
  const name = decoded(new URL(url)).split(/[/?]/).filter(Boolean).at(-1) ?? "archivo";
  // "/download?id=81" no dice qué es, y de un DWG importa saber que es 3D: el portal ya lo dijo.
  const known = format === undefined || name.toLowerCase().endsWith(`.${format}`);
  return known ? name : `${name} 3D.${format}`;
};

const MAX_INSIDE = 3;
/** Esto corre en el mismo computador que la app, que puede tener 8 GB. */
const INNER_MAX = 100 * 1024 * 1024;
/** El archivo, o si es un ZIP los 3D que trae, el que mejor se abre primero. */
async function insideOf(
  bytes: Uint8Array,
  path: string,
): Promise<Array<[string, () => Promise<Uint8Array>]>> {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return [[path, () => Promise.resolve(bytes)]];
  const { found } = await unpack(
    [{ path: "archivo.zip", file: new Blob([new Uint8Array(bytes)]) }],
    0,
    INNER_MAX,
  );
  const rank = (file: Found): number => {
    const ext = file.path.split(".").at(-1)?.toLowerCase() ?? "";
    const at = FORMATS.indexOf((ext === "stp" ? "step" : ext) as Format3d);
    return at < 0 ? FORMATS.length : at;
  };
  const models = found
    .filter(({ kind }) => kind === "model")
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, MAX_INSIDE);
  // Sin un 3D adentro se intenta igual con el ZIP: así queda dicho por qué no sirvió.
  if (models.length === 0) return [[path, () => Promise.resolve(bytes)]];
  return models.map((file) => [
    file.path,
    async () => new Uint8Array(await (await file.open()).arrayBuffer()),
  ]);
}

/** Si el portal frena al programa o cierra la sesión, aquí se para. No se insiste ni se rodea. */
async function check(page: PortalPage, shot: Snapshot | null, recipe: Recipe): Promise<void> {
  if (shot && REFUSED.test(shot.title)) {
    throw stop(
      "REFUSED",
      "El portal está frenando al programa. Me detuve: lo que falta se baja a mano.",
    );
  }
  const look = await page.run<Look>(LOOK).catch(() => null);
  if (look?.captcha) {
    throw stop(
      "CAPTCHA",
      "El portal pide demostrar que hay una persona. Me detuve: lo que falta se baja a mano.",
    );
  }
  if (look?.password && recipe.origins.some((origin) => look.href.startsWith(origin))) {
    throw stop("SIGNED_OUT", "El portal cerró la sesión. Puede seguir donde quedó.");
  }
}

const rest = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((done) => {
    if (signal.aborted || ms <= 0) return done();
    const timer = setTimeout(finish, ms);
    function finish(): void {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      done();
    }
    signal.addEventListener("abort", finish);
  });
