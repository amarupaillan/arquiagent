import "server-only";

import { z } from "zod";

import type { Database } from "../../database.types";
import { PlanError } from "../../plans/errors";
import type { Db } from "../../plans/store";
import { type AccountView, Box, seal, unseal, type Vault } from "./vault";

/**
 * Las mismas cuentas, en la base. Ahí solo llega texto cifrado: la llave (`SUPPLIER_SECRET_KEY`) vive en
 * el servidor. `admin` (service_role) se salta los permisos por organización, así que quien llama ya tiene
 * que haber revisado con la sesión de la persona que esa empresa es de su organización.
 */
const KEY_BYTES = 32;

/** null: no hay llave puesta. Una mal copiada se dice: seguir como si no estuviera guardaría en otra parte. */
export function sealKey(env: Readonly<Record<string, string | undefined>>): Buffer | null {
  const raw = env.SUPPLIER_SECRET_KEY?.trim();
  if (!raw) return null;
  const key = Buffer.from(raw, "base64");
  if (key.length !== KEY_BYTES || key.toString("base64") !== raw) {
    throw new PlanError(
      503,
      "BAD_KEY",
      "La llave SUPPLIER_SECRET_KEY del servidor está mal copiada.",
    );
  }
  return key;
}

const State = z.enum(["new", "tried", "ok", "rejected", "code", "captcha"]).catch("new");
type Event = "saved" | "disconnected" | "terms" | "ok" | "rejected" | "code" | "captcha";
const unavailable = (): PlanError =>
  new PlanError(
    503,
    "UNAVAILABLE",
    "No pude abrir las cuentas de proveedores. Vuelva a intentarlo.",
  );

export function createDbVault(
  admin: () => Db,
  key: Uint8Array,
  now: () => Date = () => new Date(),
): Vault {
  const find = async (orgId: string, site: string) => {
    const { data, error } = await admin()
      .from("supplier_account")
      .select("id, state, login_url, catalog_url, terms_at, permission_note, used_at")
      .eq("org_id", orgId)
      .eq("site", site)
      .maybeSingle();
    if (error) throw unavailable();
    return data;
  };
  const secretOf = async (id: string) => {
    const { data, error } = await admin()
      .from("supplier_account_secret")
      .select("sealed, updated_at")
      .eq("account_id", id)
      .maybeSingle();
    if (error) throw unavailable();
    return data;
  };
  const view = async (orgId: string, site: string): Promise<AccountView> => {
    const row = await find(orgId, site);
    const secret = row && (await secretOf(row.id));
    return {
      site,
      connected: Boolean(secret),
      state: State.parse(row?.state),
      login: row?.login_url ?? null,
      catalog: row?.catalog_url ?? null,
      savedAt: secret?.updated_at ?? null,
      usedAt: row?.used_at ?? null,
      termsAt: row?.terms_at ?? null,
      permission: row?.permission_note ?? null,
    };
  };
  const idOf = async (orgId: string, site: string): Promise<string> => {
    const row = await find(orgId, site);
    if (row) return row.id;
    const { error } = await admin().from("supplier_account").insert({ org_id: orgId, site });
    // 23505: la creó otra persona recién.
    if (error && error.code !== "23505") throw unavailable();
    const made = await find(orgId, site);
    if (!made) throw unavailable();
    return made.id;
  };
  const change = async (
    id: string,
    values: Database["public"]["Tables"]["supplier_account"]["Update"],
  ): Promise<void> => {
    const { error } = await admin().from("supplier_account").update(values).eq("id", id);
    if (error) throw unavailable();
  };
  const dropSecret = async (id: string): Promise<void> => {
    const { error } = await admin().from("supplier_account_secret").delete().eq("account_id", id);
    if (error) throw unavailable();
  };
  /** Si el registro falla se dice en la consola, y lo demás sigue. */
  const log = async (org_id: string, site: string, event: Event, by?: string): Promise<void> => {
    const { error } = await admin()
      .from("supplier_account_log")
      .insert({ org_id, site, event, user_id: by ?? null });
    if (error) console.error(JSON.stringify({ event: "supplier_log_failed", what: event }));
  };

  return {
    view,
    async connect(orgId, site, { user, password, login }, by) {
      const id = await idOf(orgId, site);
      // Primero se va la clave anterior: si esto se corta, ninguna clave queda con la dirección de otra.
      await dropSecret(id);
      await change(id, { login_url: login, state: "new", used_at: null });
      const { error } = await admin()
        .from("supplier_account_secret")
        .insert({
          account_id: id,
          sealed: JSON.stringify(seal(key, orgId, site, { user, password })),
          updated_at: now().toISOString(),
        });
      if (error) throw unavailable();
      await log(orgId, site, "saved", by);
      return view(orgId, site);
    },
    async disconnect(orgId, site, by) {
      const row = await find(orgId, site);
      if (row) {
        await dropSecret(row.id);
        await change(row.id, { login_url: null, state: "new", used_at: null });
        await log(orgId, site, "disconnected", by);
      }
      return view(orgId, site);
    },
    async secret(orgId, site) {
      const row = await find(orgId, site);
      const kept = row?.login_url ? await secretOf(row.id) : null;
      if (!row?.login_url || !kept) return null;
      const box = Box.safeParse(jsonOf(kept.sealed));
      const opened = box.success ? unseal(key, orgId, site, box.data) : null;
      return opened && { ...opened, login: row.login_url };
    },
    async note(orgId, site, { state, catalog, termsBy, permission }) {
      const id = await idOf(orgId, site);
      const at = now().toISOString();
      await change(id, {
        ...(state ? { state, used_at: at } : {}),
        ...(catalog === undefined ? {} : { catalog_url: catalog }),
        ...(termsBy ? { terms_by: termsBy, terms_at: at } : {}),
        ...(termsBy && permission ? { permission_note: permission } : {}),
      });
      if (termsBy) await log(orgId, site, "terms", termsBy);
      if (state && state !== "new" && state !== "tried") await log(orgId, site, state);
      return view(orgId, site);
    },
  };
}

const jsonOf = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};
