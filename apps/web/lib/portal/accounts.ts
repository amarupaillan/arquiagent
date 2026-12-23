import "server-only";

import type { Member } from "../auth/session";
import { PlanError } from "../plans/errors";
import type { Db } from "../plans/store";
import { createAdminSupabase } from "../supabase/admin";
import { allRecipes, recipeFor } from "./recipes";
import { canSeal, type Login, openLogin, SealError, sealLogin } from "./seal";

/**
 * Cuentas de la empresa en los portales. Todo parte por la sesión de la persona, así la base revisa su
 * organización y su rol. `admin` (service_role) toca solo la clave cifrada, el estado y el registro, y solo
 * de una cuenta que esa sesión ya pudo ver.
 */
export type Admin = Db;
export type AdminSource = () => Admin;

type Env = Readonly<Record<string, string | undefined>>;
export type AccountStatus = "missing" | "untested" | "connected" | "rejected";
export type Terms = "unreviewed" | "allowed" | "forbidden";
export type AccountEvent =
  | "saved"
  | "disconnected"
  | "visited"
  | "signed_in"
  | "rejected"
  | "captcha"
  | "code_missed"
  | "failed";

/** Lo que se puede mostrar. Nunca lleva el usuario ni la clave, ni cuántas letras tienen. */
export interface Account {
  id: string;
  site: string;
  status: AccountStatus;
  terms: Terms;
  termsUrl: string | null;
  permissionNote: string | null;
  lastUsedAt: string | null;
}

/** Sus términos no dejan usar el material con fines comerciales sin un permiso escrito. */
const NEEDS_WRITTEN: ReadonlySet<string> = new Set(["truemfg.com"]);

const COLUMNS =
  "id, site, status, terms, terms_url, permission_note, last_used_at, busy_since" as const;
/** Una visita que lleva más que esto se cortó: el servidor se reinició a la mitad. */
const STALE_MS = 20 * 60_000;
/** Visitas por cuenta en 24 horas. */
export const MAX_VISITS = 20;

const unavailable = (): PlanError =>
  new PlanError(
    503,
    "UNAVAILABLE",
    "No pude abrir las cuentas de proveedores. Vuelva a intentarlo.",
  );
const noPortal = (): PlanError =>
  new PlanError(404, "NO_PORTAL", "Todavía no sé entrar al portal de esa empresa.");

interface Row extends Omit<Account, "status" | "terms"> {
  status: string;
  terms: string;
  busySince: string | null;
}

async function rowsOf(db: Db, member: Member): Promise<Row[]> {
  const { data, error } = await db
    .from("supplier_account")
    .select(COLUMNS)
    .eq("org_id", member.orgId);
  if (error) throw unavailable();
  return data.map((row) => ({
    id: row.id,
    site: row.site,
    status: row.status,
    terms: row.terms,
    termsUrl: row.terms_url,
    permissionNote: row.permission_note,
    lastUsedAt: row.last_used_at,
    busySince: row.busy_since,
  }));
}

const toAccount = ({ busySince: _, ...row }: Row): Account => ({
  ...row,
  status: row.status as AccountStatus,
  terms: row.terms as Terms,
});

export async function listAccounts(db: Db, member: Member): Promise<Account[]> {
  return (await rowsOf(db, member)).map(toAccount);
}

export interface PortalView {
  site: string;
  name: string;
  /** Qué falta para poder entrar. null: está listo. */
  needs: "account" | "terms" | "new_password" | "forbidden" | null;
  lastUsedAt: string | null;
}

/** Los portales que la app conoce y qué le falta a cada uno. */
export async function listPortals(db: Db, member: Member): Promise<PortalView[]> {
  const accounts = await listAccounts(db, member);
  return allRecipes().map(({ site, name }) => {
    const account = accounts.find((item) => item.site === site);
    return { site, name, needs: needsOf(account), lastUsedAt: account?.lastUsedAt ?? null };
  });
}

function needsOf(account: Account | undefined): PortalView["needs"] {
  if (account?.terms === "forbidden") return "forbidden";
  if (!account || account.status === "missing") return "account";
  if (account.status === "rejected") return "new_password";
  return account.terms === "allowed" ? null : "terms";
}

const isAllowed = ({
  site,
  terms,
  permissionNote,
}: Pick<Row, "site" | "terms" | "permissionNote">) =>
  terms === "allowed" && (!NEEDS_WRITTEN.has(site) || permissionNote !== null);

/**
 * Si se pueden bajar archivos de un sitio. Solo se pregunta por los que exigen permiso escrito; si no se
 * alcanza a saber, no se baja.
 */
export async function mayDownload(db: Db, member: Member, site: string): Promise<boolean> {
  if (!NEEDS_WRITTEN.has(site)) return true;
  try {
    const row = (await rowsOf(db, member)).find((item) => item.site === site);
    return row !== undefined && isAllowed(row);
  } catch (error) {
    if (error instanceof PlanError) return false;
    throw error;
  }
}

// ── Lo que hace la persona ─────────────────────────────────────

async function accountFor(db: Db, member: Member, site: string): Promise<Row> {
  const find = async (): Promise<Row | undefined> =>
    (await rowsOf(db, member)).find((item) => item.site === site);
  const now = await find();
  if (now) return now;
  const { error } = await db.from("supplier_account").insert({ org_id: member.orgId, site });
  // 23505: la creó otra persona recién.
  if (error && error.code !== "23505") throw unavailable();
  const made = await find();
  if (!made) throw unavailable();
  return made;
}

/** Guarda la clave, cifrada, o la reemplaza. No la prueba: eso pasa al pedir algo del portal. */
export async function connectAccount(
  db: Db,
  member: Member,
  site: string,
  login: Login,
  admin: AdminSource = createAdminSupabase,
  env: Env = process.env,
): Promise<Account> {
  if (!recipeFor(site)) throw noPortal();
  if (!canSeal(env)) {
    throw new PlanError(
      503,
      "NO_KEY",
      "Falta la llave que cifra las claves (SUPPLIER_SECRET_KEY).",
    );
  }
  const row = await accountFor(db, member, site);
  const { sealed, keyId } = sealLogin(
    login,
    { orgId: member.orgId, site: row.site, accountId: row.id },
    env,
  );
  const server = admin();
  const secret = { sealed, key_id: keyId, updated_at: new Date().toISOString() };
  const { data, error } = await server
    .from("supplier_account_secret")
    .update(secret)
    .eq("account_id", row.id)
    .select("account_id");
  if (error) throw unavailable();
  if (data.length === 0) {
    const { error: failed } = await server
      .from("supplier_account_secret")
      .insert({ account_id: row.id, ...secret });
    if (failed) throw unavailable();
  }
  await setStatus(server, row.id, "untested");
  await note(server, member, site, "saved");
  return toAccount({ ...row, status: "untested" });
}

/** Borra la clave y la cuenta. El registro de uso queda. */
export async function disconnectAccount(
  db: Db,
  member: Member,
  site: string,
  admin: AdminSource = createAdminSupabase,
): Promise<void> {
  const { data, error } = await db
    .from("supplier_account")
    .delete()
    .eq("org_id", member.orgId)
    .eq("site", site)
    .select("id");
  if (error) throw unavailable();
  if (data.length === 0) throw new PlanError(404, "NOT_FOUND", "Esa cuenta no está.");
  await note(admin(), member, site, "disconnected");
}

/** Lo que una persona decidió después de leer los términos. La base anota quién y cuándo. */
export async function setTerms(
  db: Db,
  member: Member,
  site: string,
  terms: { terms: Terms; url: string | null; permissionNote: string | null },
): Promise<Account> {
  if (terms.terms === "allowed" && terms.url === null) {
    throw new PlanError(400, "INVALID", "Falta el enlace a los términos que revisó.");
  }
  if (terms.terms === "allowed" && NEEDS_WRITTEN.has(site) && !terms.permissionNote?.trim()) {
    throw new PlanError(
      400,
      "WRITTEN",
      "Esa empresa pide permiso escrito. Anote dónde está: quién lo dio y con qué fecha.",
    );
  }
  const row = await accountFor(db, member, site);
  const { data, error } = await db
    .from("supplier_account")
    .update({
      terms: terms.terms,
      terms_url: terms.url,
      permission_note: terms.permissionNote?.trim() || null,
    })
    .eq("id", row.id)
    .eq("org_id", member.orgId)
    .select("id");
  if (error || data.length === 0) throw unavailable();
  return toAccount({
    ...row,
    terms: terms.terms,
    termsUrl: terms.url,
    permissionNote: terms.permissionNote?.trim() || null,
  });
}

// ── Lo que hace el servidor ────────────────────────────────────

export interface Visit {
  login: Login;
  /** Anota cómo terminó y deja libre la cuenta. */
  end(event: Exclude<AccountEvent, "saved" | "disconnected" | "visited">): Promise<void>;
}

/** Aparta la cuenta para una visita y abre su clave. De dos pedidos a la vez entra uno. */
export async function beginVisit(
  db: Db,
  member: Member,
  site: string,
  admin: AdminSource = createAdminSupabase,
  env: Env = process.env,
): Promise<Visit> {
  if (!recipeFor(site)) throw noPortal();
  const row = (await rowsOf(db, member)).find((item) => item.site === site);
  const account = row && toAccount(row);
  if (!row || !account || account.status === "missing") {
    throw new PlanError(409, "NO_ACCOUNT", "Falta guardar la cuenta de esa empresa.");
  }
  if (!isAllowed(row)) {
    throw new PlanError(
      409,
      "TERMS",
      account.terms === "forbidden"
        ? "Los términos de ese portal no dejan bajar sus archivos."
        : "Antes de entrar, alguien tiene que revisar los términos del portal y marcar que lo permiten.",
    );
  }
  if (account.status === "rejected") {
    throw new PlanError(
      409,
      "REJECTED",
      "El portal rechazó la clave la última vez. Escríbala de nuevo antes de volver a entrar.",
    );
  }
  const busy = row.busySince;
  const stale = busy !== null && Date.now() - Date.parse(busy) > STALE_MS;
  const taken = new PlanError(409, "BUSY", "Ya hay una búsqueda andando en ese portal.");
  if (busy !== null && !stale) throw taken;

  const server = admin();
  const { data: past, error: unread } = await server
    .from("supplier_account_log")
    .select("created_at")
    .eq("org_id", member.orgId)
    .eq("site", site)
    .eq("event", "visited")
    .order("created_at", { ascending: false })
    .limit(MAX_VISITS);
  if (unread) throw unavailable();
  const oldest = past[MAX_VISITS - 1]?.created_at;
  if (oldest !== undefined && Date.now() - Date.parse(oldest) < 24 * 3_600_000) {
    throw new PlanError(429, "LIMIT", "Ya se entró muchas veces hoy a ese portal. Siga mañana.");
  }

  // Lo decide la base: gana el que cambia la fila mientras sigue como se leyó.
  const since = new Date().toISOString();
  const claim = server
    .from("supplier_account")
    .update({ busy_since: since, last_used_at: since })
    .eq("id", row.id);
  const { data: won, error } = await (
    busy === null ? claim.is("busy_since", null) : claim.eq("busy_since", busy)
  ).select("id");
  if (error) throw unavailable();
  if (won.length === 0) throw taken;

  const free = async (status: AccountStatus | null): Promise<void> => {
    await server
      .from("supplier_account")
      .update({ busy_since: null, ...(status === null ? {} : { status }) })
      .eq("id", row.id)
      .eq("busy_since", since);
  };
  try {
    await note(server, member, site, "visited");
    const { data: secret, error: lost } = await server
      .from("supplier_account_secret")
      .select("sealed, key_id")
      .eq("account_id", row.id)
      .maybeSingle();
    if (lost) throw unavailable();
    if (!secret) throw new PlanError(409, "NO_ACCOUNT", "Falta guardar la cuenta de esa empresa.");
    const owner = { orgId: member.orgId, site: row.site, accountId: row.id };
    const login = openLogin({ sealed: secret.sealed, keyId: secret.key_id }, owner, env);
    return {
      login,
      end: async (event) => {
        await free(event === "signed_in" ? "connected" : event === "rejected" ? "rejected" : null);
        await note(server, member, site, event);
      },
    };
  } catch (error) {
    await free(null);
    if (!(error instanceof SealError)) throw error;
    throw error.reason === "no_key"
      ? new PlanError(503, "NO_KEY", "Falta la llave que cifra las claves (SUPPLIER_SECRET_KEY).")
      : new PlanError(409, "KEY_CHANGED", "No pude abrir la clave guardada. Escríbala de nuevo.");
  }
}

async function setStatus(server: Admin, id: string, status: AccountStatus): Promise<void> {
  const { error } = await server.from("supplier_account").update({ status }).eq("id", id);
  if (error) throw unavailable();
}

/** Si el registro falla, se dice en la consola y la visita sigue. */
async function note(
  server: Admin,
  member: Member,
  site: string,
  event: AccountEvent,
): Promise<void> {
  const { error } = await server
    .from("supplier_account_log")
    .insert({ org_id: member.orgId, site, event, user_id: member.userId });
  if (error) console.error(JSON.stringify({ event: "supplier_log_failed", what: event }));
}
