import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

import { z } from "zod";

type Env = Readonly<Record<string, string | undefined>>;

/** Usuario y clave de un portal. Solo existe en memoria del servidor, y nunca va a un registro. */
export interface Login {
  user: string;
  password: string;
}
const LoginShape = z.object({ user: z.string().min(1), password: z.string().min(1) });

/** A qué cuenta pertenece una clave. Copiada a otra fila, no se abre. */
export interface SealedFor {
  orgId: string;
  site: string;
  accountId: string;
}

export interface Sealed {
  sealed: string;
  keyId: string;
}

const CIPHER = "aes-256-gcm";
const NONCE = 12;
const TAG = 16;

export class SealError extends Error {
  readonly reason: "no_key" | "other_key" | "damaged";
  constructor(reason: SealError["reason"]) {
    super(reason);
    this.name = "SealError";
    this.reason = reason;
  }
}

/** La llave vive en `SUPPLIER_SECRET_KEY`, fuera de la base: 32 bytes en base64. */
function keyFrom(env: Env): Buffer {
  const raw = env.SUPPLIER_SECRET_KEY?.trim() ?? "";
  const key = Buffer.from(raw, "base64");
  // Una llave mal copiada no se completa ni se recorta.
  if (key.length !== 32 || key.toString("base64") !== raw) throw new SealError("no_key");
  return key;
}
export function canSeal(env: Env = process.env): boolean {
  try {
    return keyFrom(env).length === 32;
  } catch {
    return false;
  }
}

/** Huella de la llave, para saber con cuál se cifró sin guardarla. */
const idOf = (key: Buffer): string =>
  createHash("sha256").update("supplier-key:").update(key).digest("hex").slice(0, 16);

const boundTo = ({ orgId, site, accountId }: SealedFor): Buffer =>
  Buffer.from(JSON.stringify(["supplier-account", 1, orgId, site, accountId]));

export function sealLogin(login: Login, owner: SealedFor, env: Env = process.env): Sealed {
  const key = keyFrom(env);
  const nonce = randomBytes(NONCE);
  const cipher = createCipheriv(CIPHER, key, nonce, { authTagLength: TAG });
  cipher.setAAD(boundTo(owner));
  const text = JSON.stringify({ user: login.user, password: login.password });
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  const sealed = Buffer.concat([nonce, cipher.getAuthTag(), body]).toString("base64");
  return { sealed, keyId: idOf(key) };
}

export function openLogin(
  { sealed, keyId }: Sealed,
  owner: SealedFor,
  env: Env = process.env,
): Login {
  const key = keyFrom(env);
  if (idOf(key) !== keyId) throw new SealError("other_key");
  const bytes = Buffer.from(sealed, "base64");
  try {
    const nonce = bytes.subarray(0, NONCE);
    const decipher = createDecipheriv(CIPHER, key, nonce, { authTagLength: TAG });
    decipher.setAAD(boundTo(owner));
    decipher.setAuthTag(bytes.subarray(NONCE, NONCE + TAG));
    const text = Buffer.concat([decipher.update(bytes.subarray(NONCE + TAG)), decipher.final()]);
    return LoginShape.parse(JSON.parse(text.toString("utf8")));
  } catch {
    // El error original puede traer parte de lo descifrado.
    throw new SealError("damaged");
  }
}
