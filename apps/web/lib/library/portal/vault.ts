import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { chmod, link, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { z } from "zod";

import type { Database, Json } from "../../database.types.ts";
import { PlanError } from "../../plans/errors.ts";
import type { Db } from "../../plans/store.ts";

/**
 * Cuentas de proveedores, en la base (`supplier_account`): cada persona ve solo la suya. El usuario y
 * la clave van cifrados (AES-256-GCM), atados a su organización, su persona, su sitio y su página de
 * ingreso. La llave vive en el computador donde corre la app: con la base sola no se pueden leer.
 *
 * No protege de quien ya entró a la sesión de ese computador: ahí están la llave y el permiso.
 */
export interface Secret {
  user: string;
  password: string;
}

const Box = z.object({ v: z.literal(2), iv: z.string(), tag: z.string(), data: z.string() });
/**
 * `new`: todavía no se prueba. `tried`: se mandó la clave y no se supo qué pasó. Se anota antes de
 * mandarla, así un corte no hace que se pruebe dos veces sin que nadie se entere.
 */
const AccountState = z.enum(["new", "tried", "ok", "rejected", "code", "captcha"]);
export type AccountState = z.infer<typeof AccountState>;
/** Lo que ve la pantalla. Ni el usuario ni la clave vuelven a salir del servidor. */
export interface AccountView {
  site: string;
  connected: boolean;
  state: AccountState;
  login: string | null;
  catalog: string | null;
  savedAt: string | null;
  usedAt: string | null;
  termsAt: string | null;
  /** Quién dio el permiso escrito y cuándo, si ese sitio lo exige. */
  permission: string | null;
}

const KEY_BYTES = 32;
/** De quién es y dónde se usa. Si algo de esto cambia en la base, lo cifrado no se abre. */
export interface Owner {
  orgId: string;
  userId: string;
  site: string;
  login: string;
}
const context = ({ orgId, userId, site, login }: Owner): Buffer =>
  Buffer.from(
    JSON.stringify(["supplier-account", 2, orgId.toLowerCase(), userId.toLowerCase(), site, login]),
  );

export function seal(key: Uint8Array, owner: Owner, { user, password }: Secret) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(context(owner));
  const text = JSON.stringify({ user, password });
  const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return {
    v: 2 as const,
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    data: data.toString("base64"),
  };
}

/** null: otra llave, otro dueño u otra página, o alguien lo cambió en la base. */
export function unseal(key: Uint8Array, owner: Owner, box: z.infer<typeof Box>): Secret | null {
  try {
    const open = createDecipheriv("aes-256-gcm", key, Buffer.from(box.iv, "base64"), {
      authTagLength: 16,
    })
      .setAAD(context(owner))
      .setAuthTag(Buffer.from(box.tag, "base64"));
    const text = Buffer.concat([open.update(Buffer.from(box.data, "base64")), open.final()]);
    return z.object({ user: z.string(), password: z.string() }).parse(JSON.parse(text.toString()));
  } catch {
    return null;
  }
}

export interface Vault {
  view(orgId: string, site: string): Promise<AccountView>;
  /** Guarda o reemplaza la cuenta. */
  connect(orgId: string, site: string, account: Secret & { login: string }): Promise<AccountView>;
  /** Borra el usuario y la clave. */
  disconnect(orgId: string, site: string): Promise<AccountView>;
  /** Solo para ingresar al portal. null: no hay cuenta, o ya no se puede leer. */
  secret(orgId: string, site: string): Promise<(Secret & { login: string }) | null>;
  note(
    orgId: string,
    site: string,
    change: { state?: AccountState; catalog?: string | null; terms?: true; permission?: string },
  ): Promise<AccountView>;
}

type Row = Database["public"]["Tables"]["supplier_account"]["Row"];
const COLUMNS = "login, catalog, secret, state, saved_at, used_at, terms_at, permission";
type Entry = Pick<
  Row,
  "login" | "catalog" | "secret" | "state" | "saved_at" | "used_at" | "terms_at" | "permission"
>;
const BLANK: Entry = {
  login: null,
  catalog: null,
  secret: null,
  state: "new",
  saved_at: null,
  used_at: null,
  terms_at: null,
  permission: null,
};

/** El detalle no se registra: puede traer la fila. */
const failed = ({ code }: { code: string }): PlanError => {
  console.error(JSON.stringify({ event: "supplier_account_failed", code }));
  if (code === "PGRST205" || code === "42P01") {
    return new PlanError(
      503,
      "NO_TABLE",
      "Falta preparar la base de datos para guardar las cuentas de los proveedores.",
    );
  }
  if (code === "23503") {
    return new PlanError(404, "NOT_FOUND", "Esa empresa no está en la lista.");
  }
  return new PlanError(503, "UNAVAILABLE", "No pude abrir las cuentas. Vuelva a intentarlo.");
};

/** Las cuentas de una persona, con su propia sesión en la base. */
export function createVault({
  db,
  userId,
  keyFile,
  now = () => new Date(),
}: {
  db: Db;
  userId: string;
  keyFile: string;
  now?: () => Date;
}): Vault {
  const read = async (orgId: string, site: string): Promise<Entry> => {
    const { data, error } = await db
      .from("supplier_account")
      .select(COLUMNS)
      .eq("org_id", orgId)
      .eq("user_id", userId)
      .eq("site", site)
      .maybeSingle();
    if (error) throw failed(error);
    return data ?? BLANK;
  };
  /** Cambia solo lo que se pide: dos cambios a la vez no se pisan. */
  const change = async (
    orgId: string,
    site: string,
    values: Partial<Entry>,
  ): Promise<AccountView> => {
    const update = async (): Promise<Entry | null> => {
      const { data, error } = await db
        .from("supplier_account")
        .update(values)
        .eq("org_id", orgId)
        .eq("user_id", userId)
        .eq("site", site)
        .select(COLUMNS)
        .maybeSingle();
      if (error) throw failed(error);
      return data;
    };
    const known = await update();
    if (known) return viewOf(site, known);
    const { data, error } = await db
      .from("supplier_account")
      .insert({ org_id: orgId, site, ...values })
      .select(COLUMNS)
      .single();
    if (!error) return viewOf(site, data);
    // Otra ventana la creó justo ahora.
    const other = error.code === "23505" ? await update() : null;
    if (!other) throw failed(error);
    return viewOf(site, other);
  };
  const key = async (create: boolean): Promise<Buffer | null> => {
    const found = await readFile(keyFile).catch(missing);
    if (found !== null) {
      if (found.length !== KEY_BYTES) throw new Error("llave inválida");
      await chmod(keyFile, 0o600);
      return found;
    }
    if (!create) return null;
    await mkdir(dirname(keyFile), { recursive: true, mode: 0o700 });
    const made = randomBytes(KEY_BYTES);
    // Entra completa y sin pisar una que ya esté: si otra persona conectó recién, vale la suya.
    const draft = `${keyFile}.${randomUUID()}`;
    await writeFile(draft, made, { mode: 0o600, flag: "wx" });
    try {
      await link(draft, keyFile);
      return made;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      return await key(false);
    } finally {
      await rm(draft, { force: true });
    }
  };

  return {
    view: async (orgId, site) => viewOf(site, await read(orgId, site)),
    async connect(orgId, site, { user, password, login }) {
      const made = await key(true);
      if (!made) throw new Error("sin llave");
      const secret = seal(made, { orgId, userId, site, login }, { user, password });
      const saved_at = now().toISOString();
      return change(orgId, site, {
        login,
        secret: secret satisfies Json,
        state: "new",
        saved_at,
        used_at: null,
      });
    },
    disconnect: (orgId, site) =>
      change(orgId, site, {
        login: null,
        secret: null,
        state: "new",
        saved_at: null,
        used_at: null,
      }),
    async secret(orgId, site) {
      const { secret, login } = await read(orgId, site);
      const box = Box.safeParse(secret);
      if (!box.success || !login) return null;
      const known = await key(false);
      const opened = known && unseal(known, { orgId, userId, site, login }, box.data);
      return opened ? { ...opened, login } : null;
    },
    note: (orgId, site, { state, catalog, terms, permission }) =>
      change(orgId, site, {
        ...(state ? { state, used_at: now().toISOString() } : {}),
        ...(catalog === undefined ? {} : { catalog }),
        ...(terms ? { terms_at: now().toISOString() } : {}),
        ...(permission ? { permission } : {}),
      }),
  };
}

const missing = (error: NodeJS.ErrnoException): null => {
  if (error.code === "ENOENT") return null;
  throw error;
};
const viewOf = (site: string, entry: Entry): AccountView => ({
  site,
  connected: entry.secret !== null,
  state: AccountState.catch("tried").parse(entry.state),
  login: entry.login,
  catalog: entry.catalog,
  savedAt: entry.saved_at,
  usedAt: entry.used_at,
  termsAt: entry.terms_at,
  permission: entry.permission,
});

type Env = Readonly<Record<string, string | undefined>>;

/** Carpeta privada de este servidor, para lo traído que no se ha guardado. null: no tiene. */
export const dataDir = (env: Env = process.env): string | null => {
  const root =
    env.ARQUIAGENT_DEMO === "1" ? env.ARQUIAGENT_DEMO_DIR || ".demo" : env.ARQUIAGENT_DATA_DIR;
  return root ? resolve(root) : null;
};

/** Dónde está la llave. Nunca en la carpeta de los datos, salvo en la demostración. */
export const keyFileOf = (env: Env = process.env): string =>
  env.ARQUIAGENT_ACCOUNTS_KEY_FILE ||
  (env.ARQUIAGENT_DEMO === "1"
    ? join(resolve(env.ARQUIAGENT_DEMO_DIR || ".demo"), "accounts.key")
    : join(homedir(), ".config", "arquiagent", "accounts.key"));
