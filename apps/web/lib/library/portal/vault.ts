import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { z } from "zod";

import { orgFileName } from "../../jsonl.ts";

/**
 * Cuentas de proveedores, en el computador donde corre la app. Con `SUPPLIER_SECRET_KEY` se usa la base
 * en vez de esto (`accounts.ts`). El usuario y la clave
 * se guardan cifrados (AES-256-GCM), atados a su organización y a su sitio. La llave vive en otra
 * carpeta: una copia de los datos no alcanza para leerlos.
 *
 * No protege de quien ya entró a la sesión del Mac: ahí están los datos y la llave.
 */
export interface Secret {
  user: string;
  password: string;
}

export const Box = z.object({ v: z.literal(1), iv: z.string(), tag: z.string(), data: z.string() });
const Signed = z.object({ at: z.string(), by: z.string() });
/**
 * `new`: todavía no se prueba. `tried`: se mandó la clave y no se supo qué pasó. Se anota antes de
 * mandarla, así un corte no hace que se pruebe dos veces sin que nadie se entere.
 */
const AccountState = z.enum(["new", "tried", "ok", "rejected", "code", "captcha"]);
export type AccountState = z.infer<typeof AccountState>;
const Entry = z.object({
  /** Dónde se escribe la clave, y en ninguna otra parte. */
  login: z.string().nullable().default(null),
  /** Por dónde parte el recorrido. */
  catalog: z.string().nullable().default(null),
  secret: Box.nullable().default(null),
  state: AccountState.default("new"),
  saved: Signed.nullable().default(null),
  used: z.string().nullable().default(null),
  /** Quién dijo que las condiciones del sitio permiten esto, y cuándo. */
  terms: Signed.nullable().default(null),
  /** Quién dio el permiso escrito y cuándo, si ese sitio lo exige. */
  permission: z.string().nullable().default(null),
});
type Entry = z.infer<typeof Entry>;
const Book = z.record(z.string(), Entry);
type Book = z.infer<typeof Book>;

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
  permission: string | null;
}

const KEY_BYTES = 32;
const context = (orgId: string, site: string): Buffer =>
  Buffer.from(JSON.stringify(["supplier-account", 1, orgId.toLowerCase(), site]));

export function seal(key: Uint8Array, orgId: string, site: string, secret: Secret) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(context(orgId, site));
  const data = Buffer.concat([cipher.update(JSON.stringify(secret), "utf8"), cipher.final()]);
  return {
    v: 1 as const,
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    data: data.toString("base64"),
  };
}

/** null: otra llave, otro sitio u otra organización, o alguien cambió el archivo. */
export function unseal(
  key: Uint8Array,
  orgId: string,
  site: string,
  box: z.infer<typeof Box>,
): Secret | null {
  try {
    const open = createDecipheriv("aes-256-gcm", key, Buffer.from(box.iv, "base64"), {
      authTagLength: 16,
    })
      .setAAD(context(orgId, site))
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
  connect(
    orgId: string,
    site: string,
    account: Secret & { login: string },
    by: string,
  ): Promise<AccountView>;
  /** Borra el usuario y la clave. */
  disconnect(orgId: string, site: string, by?: string): Promise<AccountView>;
  /** Solo para ingresar al portal. null: no hay cuenta, o ya no se puede leer. */
  secret(orgId: string, site: string): Promise<(Secret & { login: string }) | null>;
  note(
    orgId: string,
    site: string,
    change: {
      state?: AccountState;
      catalog?: string | null;
      termsBy?: string;
      /** Se guarda solo junto con `termsBy`. */
      permission?: string;
    },
  ): Promise<AccountView>;
}

export function createVault({
  dir,
  keyFile,
  now = () => new Date(),
}: {
  dir: string;
  keyFile: string;
  now?: () => Date;
}): Vault {
  const fileOf = (orgId: string): string =>
    join(dir, "suppliers", orgFileName(orgId).replace(/jsonl$/, "json"));
  let queue: Promise<unknown> = Promise.resolve();

  const read = async (orgId: string): Promise<Book> => {
    const text = await readFile(fileOf(orgId), "utf8").catch(missing);
    // Un archivo dañado se dice: darlo por vacío borraría las demás cuentas al guardar.
    return text === null ? {} : Book.parse(JSON.parse(text));
  };
  const change = (orgId: string, site: string, next: (entry: Entry) => Entry | Promise<Entry>) => {
    const done = queue.then(async () => {
      const book = await read(orgId);
      const entry = await next(entryOf(book, site));
      const file = fileOf(orgId);
      await mkdir(dirname(file), { recursive: true, mode: 0o700 });
      await writeFile(`${file}.next`, JSON.stringify({ ...book, [site]: entry }), { mode: 0o600 });
      await rename(`${file}.next`, file);
      return viewOf(site, entry);
    });
    queue = done.catch(() => undefined);
    return done;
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
    // `wx`: nunca se escribe sobre una llave que ya está.
    await writeFile(keyFile, made, { mode: 0o600, flag: "wx" });
    return made;
  };

  return {
    view: async (orgId, site) => viewOf(site, entryOf(await read(orgId), site)),
    connect: (orgId, site, { user, password, login }, by) =>
      change(orgId, site, async (entry) => {
        const made = await key(true);
        if (!made) throw new Error("sin llave");
        return {
          ...entry,
          login,
          secret: seal(made, orgId, site, { user, password }),
          state: "new",
          saved: { at: now().toISOString(), by },
          used: null,
        };
      }),
    disconnect: (orgId, site) =>
      change(orgId, site, (entry) => ({
        ...entry,
        login: null,
        secret: null,
        state: "new",
        saved: null,
        used: null,
      })),
    async secret(orgId, site) {
      const { secret, login } = entryOf(await read(orgId), site);
      const known = secret && login ? await key(false) : null;
      const opened = known && secret ? unseal(known, orgId, site, secret) : null;
      return opened && login ? { ...opened, login } : null;
    },
    note: (orgId, site, { state, catalog, termsBy, permission }) =>
      change(orgId, site, (entry) => ({
        ...entry,
        ...(state ? { state, used: now().toISOString() } : {}),
        ...(catalog === undefined ? {} : { catalog }),
        ...(termsBy ? { terms: { at: now().toISOString(), by: termsBy } } : {}),
        ...(termsBy && permission ? { permission } : {}),
      })),
  };
}

const missing = (error: NodeJS.ErrnoException): null => {
  if (error.code === "ENOENT") return null;
  throw error;
};
const entryOf = (book: Book, site: string): Entry =>
  (Object.hasOwn(book, site) ? book[site] : undefined) ?? Entry.parse({});
const viewOf = (site: string, entry: Entry): AccountView => ({
  site,
  connected: entry.secret !== null,
  state: entry.state,
  login: entry.login,
  catalog: entry.catalog,
  savedAt: entry.saved?.at ?? null,
  usedAt: entry.used,
  termsAt: entry.terms?.at ?? null,
  permission: entry.permission,
});

type Env = Readonly<Record<string, string | undefined>>;

/** Carpeta privada de este servidor. null: no tiene dónde guardar. */
export const dataDir = (env: Env = process.env): string | null => {
  const root =
    env.ARQUIAGENT_DEMO === "1" ? env.ARQUIAGENT_DEMO_DIR || ".demo" : env.ARQUIAGENT_DATA_DIR;
  return root ? resolve(root) : null;
};

const KEY = Symbol.for("arquiagent.supplier-vault");
/** Una sola por proceso, para que dos cambios a la vez no se pisen. */
export function vault(env: Env = process.env): Vault | null {
  const dir = dataDir(env);
  if (!dir) return null;
  const shared = globalThis as Record<symbol, unknown>;
  const keyFile =
    env.ARQUIAGENT_ACCOUNTS_KEY_FILE ||
    (env.ARQUIAGENT_DEMO === "1"
      ? join(dir, "accounts.key")
      : join(homedir(), ".config", "arquiagent", "accounts.key"));
  shared[KEY] ??= createVault({ dir, keyFile });
  return shared[KEY] as Vault;
}
