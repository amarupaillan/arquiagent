import "server-only";

import type { Member } from "../../auth/session";
import type { Json } from "../../database.types";
import { demoMode } from "../../demo/flag";
import { PlanError } from "../../plans/errors";
import { oneAtATime } from "../../plans/jobs";
import type { Db } from "../../plans/store";
import { publicUrl, siteOf } from "../sites";
import { type Saved, saveCandidate, savedKeys } from "../store";
import { listSuppliers, removeSupplier } from "../supplier-store";
import type { Supplier } from "../suppliers";
import type { Dims } from "../types";
import { accountsOf } from "./accounts";
import {
  answerCode,
  isRunning,
  type ModelsRun,
  runOf,
  endRun,
  haltRun,
  startRun as startModels,
  startTour,
} from "./agent/runs";
import { browserSessions } from "./browser";
import type { Brought } from "./crawl";
import { DEMO_PORTAL, demoPortal } from "./demo";
import { demoTour } from "./agent/demo";
import { forgetTour, readTour } from "./agent/tour-store";
import type { Tour } from "./agent/tour";
import type { RunLimit } from "./limits";
import { createRuns, type Runs, type RunView } from "./runs";
import { type AccountView, dataDir, type Vault } from "./vault";
import { MIN_PERMISSION, needsWritten } from "./written";

/** Un proveedor en la pantalla: su cuenta y lo último que se trajo de él. */
export interface SupplierDesk extends Supplier {
  account: AccountView;
  run: RunView;
  /** La última vez que se entró a buscar archivos 3D. */
  models: ModelsRun | null;
  /** Hasta dónde se ha recorrido el portal entero. null: nunca. */
  tour: TourView | null;
}
export interface TourView extends Pick<Tour, "items" | "problems" | "opened" | "at"> {
  /** Páginas que faltan por mirar, de las que se conocen. */
  left: number;
}

const KEY = Symbol.for("arquiagent.supplier-runs");
/** Uno solo por proceso: ahí se ve si hay un recorrido andando. */
function theRuns(): Runs {
  const dir = dataDir();
  if (!dir) {
    throw new PlanError(
      503,
      "NO_FOLDER",
      "Este servidor no puede traer equipos. Funciona en el computador de la oficina.",
    );
  }
  const shared = globalThis as Record<symbol, unknown>;
  shared[KEY] ??= createRuns({
    dir,
    // En la demostración nunca se sale a internet.
    open: browserSessions(demoMode() ? { serve: demoPortal } : {}),
  });
  return shared[KEY] as Runs;
}
const tools = (db: Db, member: Member): { accounts: Vault; runs: Runs } => ({
  accounts: accountsOf(db, member),
  runs: theRuns(),
});

/** Conectar, traer y quitar la misma empresa van de a uno: quitarla no deja nada andando atrás. */
const inTurn = <T>(member: Member, site: string, act: () => Promise<T>): Promise<T> =>
  oneAtATime(`proveedor:${member.orgId}:${site}`, act);

/** Solo empresas de la lista de esta organización: su sitio está permitido (D20). */
async function supplierOf(db: Db, member: Member, site: string): Promise<Supplier> {
  const found = (await listSuppliers(db, member)).find((item) => item.site === site);
  if (!found) throw new PlanError(404, "NOT_FOUND", "Esa empresa no está en la lista.");
  return found;
}

export async function deskOf(db: Db, member: Member, site: string): Promise<SupplierDesk> {
  return deskFor(db, member, await supplierOf(db, member, site));
}
async function deskFor(db: Db, member: Member, supplier: Supplier): Promise<SupplierDesk> {
  const { accounts, runs } = tools(db, member);
  const [account, run] = await Promise.all([
    accounts.view(member.orgId, supplier.site),
    runs.view(member.orgId, supplier.site),
  ]);
  const working = run.state === "signing" || run.state === "reading";
  // Mientras trabaja se pregunta cada dos segundos: qué está guardado se mira al terminar.
  const saved = working || run.items.length === 0 ? null : await savedKeys(db, member);
  const items = run.items.map((item) => ({
    ...item,
    saved: saved?.get(`${item.origin}:${item.url}`) ?? null,
  }));
  const models = runOf(member, supplier.site);
  const trail = await readTour(member, supplier.site);
  const tour = trail && {
    items: trail.items,
    problems: trail.problems,
    opened: trail.opened,
    at: trail.at,
    left: trail.queue.length,
  };
  return { ...supplier, account, run: { ...run, items }, models, tour };
}

export async function allDesks(db: Db, member: Member): Promise<SupplierDesk[]> {
  const suppliers = await listSuppliers(db, member);
  return Promise.all(suppliers.map((supplier) => deskFor(db, member, supplier)));
}

/** Se mandó la clave y no se confirmó que entrara: otra vez, solo si la persona lo pide. */
const NEEDS_RETRY: ReadonlySet<string> = new Set(["tried", "code", "captcha"]);

const badAddress = (): PlanError =>
  new PlanError(
    400,
    "INVALID",
    "Copie la dirección completa de la página donde se escribe la clave, desde https.",
  );

export async function connectAccount(
  db: Db,
  member: Member,
  site: string,
  input: { user: string; password: string; login: string },
): Promise<SupplierDesk> {
  return inTurn(member, site, () => connect(db, member, site, input));
}
async function connect(
  db: Db,
  member: Member,
  site: string,
  input: { user: string; password: string; login: string },
): Promise<SupplierDesk> {
  const supplier = await supplierOf(db, member, site);
  const { accounts, runs } = tools(db, member);
  const typed = input.login.trim();
  if (/^http:/i.test(typed)) throw badAddress();
  const login = publicUrl(/^https:/i.test(typed) ? typed : `https://${typed}`);
  if (!login) throw badAddress();
  await Promise.all([runs.stop(member.orgId, site), endRun(member, site)]);
  await accounts.connect(member.orgId, site, {
    user: input.user,
    password: input.password,
    login: login.href,
  });
  return deskFor(db, member, supplier);
}

export async function disconnectAccount(
  db: Db,
  member: Member,
  site: string,
): Promise<SupplierDesk> {
  return inTurn(member, site, async () => {
    const supplier = await supplierOf(db, member, site);
    const { accounts, runs } = tools(db, member);
    await Promise.all([runs.stop(member.orgId, site), endRun(member, site)]);
    await accounts.disconnect(member.orgId, site);
    return deskFor(db, member, supplier);
  });
}

/** Saca una empresa de la lista. La base borra con ella las cuentas de todos en ese portal. */
export function dropSupplier(db: Db, member: Member, site: string): Promise<void> {
  return inTurn(member, site, async () => {
    // Fuera de la oficina no hay nada traído.
    if (dataDir() && publicUrl(`https://${site}`)) await theRuns().forget(member.orgId, site);
    await endRun(member, site);
    await forgetTour(member, site);
    await removeSupplier(db, member, site);
  });
}

interface RunInput {
  limit: RunLimit;
  useAccount: boolean;
  fresh: boolean;
  catalog: string | null;
  /** La persona dice que las condiciones del sitio lo permiten. */
  allowed: boolean;
  /** Quién dio el permiso escrito y cuándo, si ese sitio lo exige. */
  permission?: string | null | undefined;
  /** Sabe que la vez anterior no se supo si la clave servía, y quiere probar de nuevo. */
  retry: boolean;
}

export function startRun(
  db: Db,
  member: Member,
  site: string,
  input: RunInput,
): Promise<SupplierDesk> {
  return inTurn(member, site, () => begin(db, member, site, input));
}

async function begin(db: Db, member: Member, site: string, input: RunInput): Promise<SupplierDesk> {
  const supplier = await supplierOf(db, member, site);
  const { accounts, runs } = tools(db, member);
  const now = await accounts.view(member.orgId, site);
  const terms = termsOf(now, input);
  if (isRunning(member, site)) throw busyHere();
  const catalog = input.catalog?.trim() || null;
  const at = catalog ? publicUrl(/^https?:/i.test(catalog) ? catalog : `https://${catalog}`) : null;
  if (catalog && (!at || siteOf(at) !== site)) {
    throw new PlanError(400, "INVALID", `Esa página no es de ${supplier.name} (${site}).`);
  }
  if (input.useAccount && now.state === "rejected") {
    throw new PlanError(
      409,
      "REJECTED",
      "El portal no aceptó esa clave. Cámbiela antes de probar otra vez, para que no bloquee la cuenta.",
    );
  }
  if (input.useAccount && !input.retry && NEEDS_RETRY.has(now.state)) throw unsure();
  const reply = await runs.start({
    vault: accounts,
    orgId: member.orgId,
    site,
    limit: input.limit,
    useAccount: input.useAccount && now.connected,
    fresh: input.fresh,
    retry: input.retry,
    prepare: () =>
      accounts
        .note(member.orgId, site, {
          catalog: at?.href ?? null,
          ...terms,
        })
        .then(() => undefined),
  });
  if (!reply.started) {
    if (reply.busy === site) throw busyHere();
    throw new PlanError(
      409,
      "BUSY",
      "Estoy trayendo equipos de otra empresa. Espere a que termine, o deténgala.",
    );
  }
  return deskFor(db, member, supplier);
}

const busyHere = (): PlanError =>
  new PlanError(409, "BUSY", "Ya estoy trayendo equipos de esa empresa.");
const unsure = (): PlanError =>
  new PlanError(
    409,
    "RETRY",
    "La vez anterior no quedó claro si entró. Confirme que la clave es correcta para probar otra vez.",
  );

/** Lo que se anota de las condiciones del sitio. Falla si todavía nadie confirmó que lo permiten. */
function termsOf(
  { site, termsAt, permission: known }: AccountView,
  { allowed, permission: typed }: Pick<RunInput, "allowed" | "permission">,
): { terms?: true; permission?: string } {
  const permission = typed?.trim() || null;
  if (!allowed && termsAt === null) {
    throw new PlanError(409, "TERMS", "Primero confirme que ese sitio permite traer sus fichas.");
  }
  if (needsWritten(site) && !known && (!allowed || (permission ?? "").length < MIN_PERMISSION)) {
    throw new PlanError(
      409,
      "WRITTEN",
      "Esa empresa pide permiso escrito. Anote quién lo dio y con qué fecha.",
    );
  }
  if (!allowed) return {};
  return { terms: true, ...(permission ? { permission } : {}) };
}

/** Entra con la cuenta a buscar los archivos 3D de lo que se pide. Sigue sola: la pantalla pregunta cómo va. */
export function findModels(
  db: Db,
  member: Member,
  site: string,
  input: Pick<RunInput, "allowed" | "permission" | "retry"> & { said: string },
): Promise<SupplierDesk> {
  return inTurn(member, site, async () => {
    const supplier = await supplierOf(db, member, site);
    const { accounts, runs } = tools(db, member);
    const [now, run] = await Promise.all([
      accounts.view(member.orgId, site),
      runs.view(member.orgId, site),
    ]);
    const terms = termsOf(now, input);
    if (run.state === "signing" || run.state === "reading") throw busyHere();
    // El código sí se puede escribir aquí: que lo haya pedido antes no es motivo para preguntar.
    if (!input.retry && (now.state === "tried" || now.state === "captcha")) throw unsure();
    if (terms.terms) await accounts.note(member.orgId, site, terms);
    startModels({ db, member, supplier, vault: accounts }, input.said);
    return deskFor(db, member, supplier);
  });
}

/** Recorre el portal entero con la cuenta y guarda cada equipo con su ficha, sus fotos y su 3D. */
export function tourPortal(
  db: Db,
  member: Member,
  site: string,
  input: Pick<RunInput, "allowed" | "permission" | "retry"> & { fresh: boolean },
): Promise<SupplierDesk> {
  return inTurn(member, site, async () => {
    const supplier = await supplierOf(db, member, site);
    const { accounts, runs } = tools(db, member);
    const [now, run] = await Promise.all([
      accounts.view(member.orgId, site),
      runs.view(member.orgId, site),
    ]);
    const terms = termsOf(now, input);
    // Se trae todo: de cualquier marca queda escrito quién lo permitió.
    const permission = terms.permission ?? now.permission;
    if (!permission || permission.length < MIN_PERMISSION) {
      throw new PlanError(
        409,
        "WRITTEN",
        "Anote quién de la marca dio el permiso y con qué fecha.",
      );
    }
    if (run.state === "signing" || run.state === "reading") throw busyHere();
    if (!input.retry && (now.state === "tried" || now.state === "captcha")) throw unsure();
    if (terms.terms) await accounts.note(member.orgId, site, terms);
    const before = input.fresh ? null : await readTour(member, site);
    startTour(
      { db, member, supplier, vault: accounts },
      before && before.queue.length > 0 ? before : null,
      permission,
      demoMode() && site === DEMO_PORTAL.site ? demoTour() : {},
    );
    return deskFor(db, member, supplier);
  });
}

/** Detiene la visita con la cuenta. Lo guardado queda, y el recorrido se puede seguir. */
export async function haltModels(db: Db, member: Member, site: string): Promise<SupplierDesk> {
  const supplier = await supplierOf(db, member, site);
  haltRun(member, site);
  return deskFor(db, member, supplier);
}

export async function giveCode(
  db: Db,
  member: Member,
  site: string,
  { run, code }: { run: string; code: string },
): Promise<SupplierDesk> {
  const supplier = await supplierOf(db, member, site);
  answerCode(member, site, run, code);
  return deskFor(db, member, supplier);
}

export async function stopRun(db: Db, member: Member, site: string): Promise<SupplierDesk> {
  const supplier = await supplierOf(db, member, site);
  await theRuns().stop(member.orgId, site);
  return deskFor(db, member, supplier);
}

async function broughtItem(member: Member, site: string, url: string): Promise<Brought> {
  const { items } = await theRuns().view(member.orgId, site);
  const item = items.find((other) => other.url === url);
  if (!item) throw new PlanError(404, "NOT_FOUND", "Ese equipo ya no está en la lista.");
  return item;
}

/** Guarda en la librería, como borrador, un equipo que la persona eligió. */
export async function saveBrought(
  db: Db,
  member: Member,
  site: string,
  { url, dims }: { url: string; dims?: Dims | undefined },
): Promise<Saved> {
  await supplierOf(db, member, site);
  const item = await broughtItem(member, site, url);
  // Un requisito que la página contradice no se guarda: no se sabe cuál es.
  const needs = item.needs.flatMap(({ type, spec, source }) =>
    spec === null ? [] : [{ type, spec, source: `${item.url} · ${source}` }],
  );
  return saveCandidate(db, member, item, { dims, requirements: needs as unknown as Json });
}

export const photoOf = async (
  db: Db,
  member: Member,
  site: string,
  url: string,
): Promise<string | null> => {
  await supplierOf(db, member, site);
  return (await broughtItem(member, site, url)).photo;
};
