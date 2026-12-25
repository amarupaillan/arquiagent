import "server-only";

import type { Member } from "../../../auth/session";
import { fetchFile, openHttps } from "../../fetch-file";
import { addFromPortal, MODEL_MAX } from "../../store";
import { demoMode } from "../../../demo/flag";
import { PlanError } from "../../../plans/errors";
import type { Db } from "../../../plans/store";
import type { Supplier } from "../../suppliers";
import type { AccountState, Vault } from "../vault";
import { needsWritten } from "../written";
import { textCarries } from "../leak";
import { BrowserError, cookieHeader, type PortalBrowser, type PortalPage } from "./browser";
import { browserSetup, launchBrowser } from "./cdp";
import { gather, type GatherOptions, type PortalItem } from "./gather";
import { type Reach, reachOf, type Recipe, recipeOf } from "./recipes";
import { signIn, type SignIn, type SignInOptions } from "./sign-in";

export interface Brought {
  /** Nuevos en la librería. */
  added: Array<{ id: string; name: string; ready: boolean }>;
  /** Ya estaban, y ahora tienen su archivo 3D. */
  completed: Array<{ id: string; name: string; ready: boolean }>;
  /** Ya estaban completos: no se bajó nada. */
  repeated: Array<{ id: string; name: string }>;
  /** El portal los ofrecía y el archivo no bajó o no era un 3D. */
  failed: string[];
}

export type BringStep = "opening" | "signing_in" | "looking" | "saving";

export interface BringDeps {
  /** Enciende el navegador. Se cambia en las pruebas. */
  launch?: () => Promise<PortalBrowser>;
  recipe?: Recipe;
  reach?: Reach;
  /** Baja un archivo con la sesión abierta. */
  download?: (url: string, page: PortalPage) => Promise<Uint8Array | null>;
  gather?: GatherOptions;
  signIn?: Omit<SignInOptions, "askCode">;
  env?: Readonly<Record<string, string | undefined>>;
}

const WHY: Record<Exclude<SignIn, "in">, string> = {
  rejected:
    "El portal no aceptó el usuario o la clave. No volví a probar, para no bloquear la cuenta.",
  captcha: "El portal pide demostrar que hay una persona. Ahí me detengo: baje el archivo a mano.",
  moved:
    "El portal pide ingresar en una dirección que no es la que usted indicó. No escribí la clave ahí.",
  no_form: "No encontré dónde ingresar: el portal cambió su página.",
  unproven:
    "Mandé la clave, pero el portal no dejó claro si entré. Revísela en el sitio antes de probar otra vez.",
  code_missed:
    "Faltó el código de verificación, o no sirvió. Pídalo de nuevo cuando lo tenga a mano.",
};

/** Cómo queda la cuenta según lo que pasó al ingresar. Lo demás no dice nada de la clave. */
const STATE: Partial<Record<SignIn, AccountState>> = {
  in: "ok",
  rejected: "rejected",
  captcha: "captcha",
  code_missed: "code",
  // La clave no llegó a salir del navegador.
  no_form: "new",
  moved: "new",
};

export const stop = (code: string, message: string): PlanError => new PlanError(409, code, message);

/** La clave, la receta y por dónde se puede andar, si se puede entrar. */
async function prepare(member: Member, supplier: Supplier, vault: Vault, deps: BringDeps) {
  const { site } = supplier;
  const account = await vault.view(member.orgId, site);
  if (!account.connected) throw stop("NO_ACCOUNT", "Primero conecte la cuenta de esa empresa.");
  if (account.termsAt === null || (needsWritten(site) && !account.permission)) {
    throw stop("TERMS", "Primero confirme que ese sitio permite traer sus archivos.");
  }
  if (account.state === "rejected") {
    throw stop(
      "REJECTED",
      "El portal no aceptó esa clave. Cámbiela antes de probar otra vez, para que no bloquee la cuenta.",
    );
  }
  const login = await vault.secret(member.orgId, site);
  const recipe = deps.recipe ?? recipeOf(supplier, account);
  if (!login || !recipe) {
    throw stop("UNREADABLE", "No pude abrir la clave guardada. Escríbala de nuevo.");
  }
  return { login, recipe, reach: deps.reach ?? reachOf(site, account.login) };
}

/** Cómo se avisa lo que va pasando. Con `signal`, quien la pidió puede detener la visita. */
export type Visit = Pick<SignInOptions, "askCode"> & {
  onStep: (step: BringStep) => void;
  signal?: AbortSignal;
};

interface Inside {
  page: PortalPage;
  recipe: Recipe;
  reach: Reach;
  /** Baja un archivo con la sesión abierta. null: no se pudo. */
  download: (url: string) => Promise<Uint8Array | null>;
  /** La clave, para revisar que no se asome en lo que se anota. */
  password: string;
}
export interface Who {
  db: Db;
  member: Member;
  supplier: Supplier;
  vault: Vault;
}

/** Si la detienen no espera a que termine de bajar: lo que llegue después se bota. */
function orNull<T>(work: Promise<T | null>, signal?: AbortSignal): Promise<T | null> {
  if (!signal) return work;
  return new Promise((done, fail) => {
    const halt = (): void => done(null);
    if (signal.aborted) halt();
    signal.addEventListener("abort", halt);
    work.then(done, fail).finally(() => signal.removeEventListener("abort", halt));
  });
}

/** Entra al portal, hace lo pedido con la sesión abierta, y cierra el navegador pase lo que pase. */
export async function inPortal<T>(
  { member, supplier, vault }: Who,
  { askCode, onStep, signal }: Visit,
  deps: BringDeps,
  work: (inside: Inside) => Promise<T>,
): Promise<T> {
  const launch = deps.launch ?? launcher(deps.env);
  const { login, recipe, reach } = await prepare(member, supplier, vault, deps);
  let browser: PortalBrowser | null = null;
  // Detenida, no anota nada más: la cuenta ya puede ser otra.
  const halted = (): void => {
    if (signal?.aborted) throw stop("STOPPED", "Quedó detenido.");
  };
  const close = (): void => void browser?.close().catch(() => undefined);
  try {
    halted();
    onStep("opening");
    browser = await launch();
    halted();
    signal?.addEventListener("abort", close);
    const page = await browser.page();
    const own = (host: string): boolean => reach.open(`https://${host}/`) !== null;
    const { only } = browser;
    onStep("signing_in");
    const result = await signIn(page, recipe, login, reach, {
      ...deps.signIn,
      askCode,
      lock: (on) => only(on ? own : null),
      // Antes de mandarla: si algo se corta al medio, la próxima vez se pregunta.
      onAttempt: async () => {
        halted();
        await vault.note(member.orgId, supplier.site, { state: "tried" });
        halted();
      },
    });
    halted();
    const state = STATE[result];
    if (state) await vault.note(member.orgId, supplier.site, { state });
    if (result !== "in") throw stop(result.toUpperCase(), WHY[result]);
    onStep("looking");
    const download = deps.download ?? downloaderFor(reach);
    return await work({
      page,
      recipe,
      reach,
      password: login.password,
      download: (url) => orNull(download(url, page), signal),
    });
  } catch (error) {
    if (!(error instanceof BrowserError)) throw error;
    console.error(JSON.stringify({ event: "portal_browser_failed", reason: error.reason }));
    throw error.reason === "not_installed"
      ? noBrowser()
      : new PlanError(502, "PORTAL", "El portal no contestó. Pruebe otra vez en un rato.");
  } finally {
    signal?.removeEventListener("abort", close);
    await browser?.close().catch(() => undefined);
  }
}

/**
 * Entra al portal, junta los 3D de lo que se pidió y los deja en la librería, sin repetir. Los que entran
 * quedan "por confirmar": que una persona los pida es lo que autoriza a guardarlos.
 */
export function bringFromPortal(
  who: Who,
  said: string,
  how: Visit,
  deps: BringDeps = {},
): Promise<Brought> {
  return inPortal(who, how, deps, async ({ page, recipe, reach, download, password }) => {
    const { items } = await gather(page, recipe, said, reach, deps.gather);
    if (textCarries(JSON.stringify(items), password)) {
      throw stop("PORTAL", "El portal mostró su clave en una página. Paré y no guardé nada.");
    }
    how.onStep("saving");
    return keep(who.db, who.member, recipe, items, download, how.signal);
  });
}

const noBrowser = (): PlanError =>
  new PlanError(
    503,
    "NO_BROWSER",
    "Falta el navegador que entra a los portales (PORTAL_BROWSER_BIN en el servidor).",
  );

/** Se revisa antes de abrir la clave: sin navegador no hay visita. */
function launcher(env: BringDeps["env"]): () => Promise<PortalBrowser> {
  if (demoMode()) throw stop("DEMO", "En la demostración no se entra a portales de verdad.");
  const setup = browserSetup(env);
  if (!setup) throw noBrowser();
  return () => launchBrowser(setup);
}

/** Con las cookies de la sesión, solo hacia el portal, y con los mismos controles de cualquier descarga. */
const downloaderFor =
  (reach: Reach) =>
  async (url: string, page: PortalPage): Promise<Uint8Array | null> => {
    const cookies = await page.cookies();
    return fetchFile(url, {
      max: MODEL_MAX,
      allowed: (next) => reach.open(next.href) !== null,
      open: openHttps((next): Record<string, string> => {
        const cookie = cookieHeader(cookies, next);
        return cookie === null ? {} : { cookie };
      }),
    });
  };

/** De a uno: cada archivo pesa hasta 50 MB. Uno que falla no bota a los demás. */
async function keep(
  db: Db,
  member: Member,
  recipe: Recipe,
  items: readonly PortalItem[],
  download: (url: string) => Promise<Uint8Array | null>,
  signal?: AbortSignal,
): Promise<Brought> {
  const brought: Brought = { added: [], completed: [], repeated: [], failed: [] };
  for (const item of items) {
    if (signal?.aborted) break;
    const { result, product } = await addFromPortal(db, member, item, recipe.brand, () =>
      download(item.file.url),
    );
    if (product === null) {
      brought.failed.push(item.title);
      continue;
    }
    const { id, name } = product;
    if (result === "repeated") brought.repeated.push({ id, name });
    else brought[result].push({ id, name, ready: product.model3d?.ready ?? false });
  }
  return brought;
}
