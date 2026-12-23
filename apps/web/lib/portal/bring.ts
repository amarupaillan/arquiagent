import "server-only";

import type { Member } from "../auth/session";
import { fetchFile, openHttps } from "../library/fetch-file";
import { addFromPortal, MODEL_MAX } from "../library/store";
import { PlanError } from "../plans/errors";
import type { Db } from "../plans/store";
import { type AdminSource, beginVisit } from "./accounts";
import { BrowserError, cookieHeader, type PortalBrowser, type PortalPage } from "./browser";
import { browserSetup, launchBrowser } from "./cdp";
import { gather, type GatherOptions, type PortalItem } from "./gather";
import { type Reach, reachOf, type Recipe, recipeFor } from "./recipes";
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
  admin?: AdminSource;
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
  moved: "El portal pide ingresar en una dirección que no conozco. No escribí la clave ahí.",
  no_form: "No encontré dónde ingresar: el portal cambió su página.",
  code_missed:
    "Faltó el código de verificación, o no sirvió. Pídalo de nuevo cuando lo tenga a mano.",
};

/**
 * Entra al portal, junta los 3D de lo que se pidió y los deja en la librería, sin repetir. Los que entran
 * quedan "por confirmar": que una persona los pida es lo que autoriza a guardarlos.
 */
export async function bringFromPortal(
  db: Db,
  member: Member,
  site: string,
  said: string,
  { askCode, onStep }: Pick<SignInOptions, "askCode"> & { onStep: (step: BringStep) => void },
  deps: BringDeps = {},
): Promise<Brought> {
  const recipe = deps.recipe ?? recipeFor(site);
  if (!recipe)
    throw new PlanError(404, "NO_PORTAL", "Todavía no sé entrar al portal de esa empresa.");
  const reach = deps.reach ?? reachOf(site);
  const launch = deps.launch ?? launcher(deps.env);
  const visit = await beginVisit(db, member, site, deps.admin, deps.env);
  let ended = false;
  const end: typeof visit.end = async (event) => {
    ended = true;
    await visit.end(event);
  };
  let browser: PortalBrowser | null = null;
  try {
    onStep("opening");
    browser = await launch();
    const page = await browser.page();
    onStep("signing_in");
    const result = await signIn(page, recipe, visit.login, reach, { ...deps.signIn, askCode });
    if (result !== "in") {
      await end(result === "moved" || result === "no_form" ? "failed" : result);
      throw new PlanError(409, result.toUpperCase(), WHY[result]);
    }
    onStep("looking");
    const { items } = await gather(page, recipe, said, reach, deps.gather);
    onStep("saving");
    const download = deps.download ?? downloaderFor(reach);
    const brought = await keep(db, member, recipe, items, (url) => download(url, page));
    await end("signed_in");
    return brought;
  } catch (error) {
    if (!(error instanceof BrowserError)) throw error;
    console.error(JSON.stringify({ event: "portal_browser_failed", reason: error.reason }));
    throw error.reason === "not_installed"
      ? noBrowser()
      : new PlanError(502, "PORTAL", "El portal no contestó. Pruebe otra vez en un rato.");
  } finally {
    if (!ended) await visit.end("failed").catch(() => undefined);
    await browser?.close().catch(() => undefined);
  }
}

const noBrowser = (): PlanError =>
  new PlanError(
    503,
    "NO_BROWSER",
    "Falta el navegador que entra a los portales (PORTAL_BROWSER_BIN en el servidor).",
  );

/** Se revisa antes de apartar la cuenta: sin navegador no hay visita. */
function launcher(env: BringDeps["env"]): () => Promise<PortalBrowser> {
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
): Promise<Brought> {
  const brought: Brought = { added: [], completed: [], repeated: [], failed: [] };
  for (const item of items) {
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
