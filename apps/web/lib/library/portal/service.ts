import "server-only";

import type { Member } from "../../auth/session";
import type { Json } from "../../database.types";
import { demoMode } from "../../demo/flag";
import { PlanError } from "../../plans/errors";
import type { Db } from "../../plans/store";
import { publicUrl, siteOf } from "../sites";
import { type Saved, saveCandidate, savedKeys } from "../store";
import { listSuppliers } from "../supplier-store";
import type { Supplier } from "../suppliers";
import type { Dims } from "../types";
import { browserSessions } from "./browser";
import type { Brought } from "./crawl";
import { demoPortal } from "./demo";
import type { RunLimit } from "./limits";
import { createRuns, type Runs, type RunView } from "./runs";
import { type AccountView, dataDir, type Vault, vault } from "./vault";

/** Un proveedor en la pantalla: su cuenta y lo último que se trajo de él. */
export interface SupplierDesk extends Supplier {
  account: AccountView;
  run: RunView;
}

const KEY = Symbol.for("arquiagent.supplier-runs");
/** Uno solo por proceso: ahí se ve si hay un recorrido andando. */
function tools(): { accounts: Vault; runs: Runs } {
  const accounts = vault();
  const dir = dataDir();
  if (!accounts || !dir) {
    throw new PlanError(
      503,
      "NO_FOLDER",
      "Este servidor no tiene dónde guardar las cuentas. Funciona en el computador de la oficina.",
    );
  }
  const shared = globalThis as Record<symbol, unknown>;
  shared[KEY] ??= createRuns({
    dir,
    vault: accounts,
    // En la demostración nunca se sale a internet.
    open: browserSessions(demoMode() ? { serve: demoPortal } : {}),
  });
  return { accounts, runs: shared[KEY] as Runs };
}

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
  const { accounts, runs } = tools();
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
  return { ...supplier, account, run: { ...run, items } };
}

export async function allDesks(db: Db, member: Member): Promise<SupplierDesk[]> {
  const suppliers = await listSuppliers(db, member);
  return Promise.all(suppliers.map((supplier) => deskFor(db, member, supplier)));
}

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
  const supplier = await supplierOf(db, member, site);
  const { accounts, runs } = tools();
  const typed = input.login.trim();
  if (/^http:/i.test(typed)) throw badAddress();
  const login = publicUrl(/^https:/i.test(typed) ? typed : `https://${typed}`);
  if (!login) throw badAddress();
  await runs.stop(member.orgId, site);
  await accounts.connect(
    member.orgId,
    site,
    { user: input.user, password: input.password, login: login.href },
    member.userId,
  );
  return deskFor(db, member, supplier);
}

export async function disconnectAccount(
  db: Db,
  member: Member,
  site: string,
): Promise<SupplierDesk> {
  const supplier = await supplierOf(db, member, site);
  const { accounts, runs } = tools();
  await runs.stop(member.orgId, site);
  await accounts.disconnect(member.orgId, site);
  return deskFor(db, member, supplier);
}

/** Al sacar una empresa de la lista también se borran su clave y lo que no se guardó. */
export async function forgetSupplier(member: Member, site: string): Promise<void> {
  if (!dataDir()) return;
  const { accounts, runs } = tools();
  await runs.forget(member.orgId, site);
  await accounts.disconnect(member.orgId, site);
}

export async function startRun(
  db: Db,
  member: Member,
  site: string,
  input: {
    limit: RunLimit;
    useAccount: boolean;
    fresh: boolean;
    catalog: string | null;
    /** La persona dice que las condiciones del sitio lo permiten. */
    allowed: boolean;
  },
): Promise<SupplierDesk> {
  const supplier = await supplierOf(db, member, site);
  const { accounts, runs } = tools();
  const now = await accounts.view(member.orgId, site);
  if (!input.allowed && now.termsAt === null) {
    throw new PlanError(409, "TERMS", "Primero confirme que ese sitio permite traer sus fichas.");
  }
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
  const reply = await runs.start({
    orgId: member.orgId,
    site,
    limit: input.limit,
    useAccount: input.useAccount && now.connected,
    fresh: input.fresh,
    prepare: () =>
      accounts
        .note(member.orgId, site, {
          catalog: at?.href ?? null,
          ...(input.allowed ? { termsBy: member.userId } : {}),
        })
        .then(() => undefined),
  });
  if (!reply.started) {
    const same = reply.busy === site;
    throw new PlanError(
      409,
      "BUSY",
      same
        ? "Ya estoy trayendo equipos de esa empresa."
        : "Estoy trayendo equipos de otra empresa. Espere a que termine, o deténgala.",
    );
  }
  return deskFor(db, member, supplier);
}

export async function stopRun(db: Db, member: Member, site: string): Promise<SupplierDesk> {
  const supplier = await supplierOf(db, member, site);
  await tools().runs.stop(member.orgId, site);
  return deskFor(db, member, supplier);
}

async function broughtItem(member: Member, site: string, url: string): Promise<Brought> {
  const { items } = await tools().runs.view(member.orgId, site);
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
