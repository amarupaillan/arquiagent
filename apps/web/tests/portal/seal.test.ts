import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import { canSeal, openLogin, SealError, sealLogin } from "../../lib/portal/seal";

const env = { SUPPLIER_SECRET_KEY: randomBytes(32).toString("base64") };
const owner = { orgId: "org-a", site: "rational-online.com", accountId: "cuenta-1" };
const login = { user: "compras@example.com", password: 'ñandú 42 "x"' };

const reasonOf = (run: () => unknown): string | null => {
  try {
    run();
    return null;
  } catch (error) {
    return error instanceof SealError ? error.reason : "otro";
  }
};

describe("clave cifrada", () => {
  it("vuelve igual, y cifrada dos veces no se repite ni se deja leer", () => {
    const one = sealLogin(login, owner, env);
    const two = sealLogin(login, owner, env);
    expect(openLogin(one, owner, env)).toEqual(login);
    expect(one.sealed).not.toBe(two.sealed);
    const raw = Buffer.from(one.sealed, "base64").toString("latin1");
    expect(raw).not.toContain("compras");
    expect(one.keyId).toMatch(/^[0-9a-f]{16}$/);
  });

  it("copiada a otra organización, sitio o cuenta no se abre", () => {
    const sealed = sealLogin(login, owner, env);
    for (const other of [{ orgId: "org-b" }, { site: "unox.com" }, { accountId: "cuenta-2" }]) {
      expect(reasonOf(() => openLogin(sealed, { ...owner, ...other }, env))).toBe("damaged");
    }
  });

  it("con otra llave, sin llave o cambiada en una letra no se abre", () => {
    const sealed = sealLogin(login, owner, env);
    const other = { SUPPLIER_SECRET_KEY: randomBytes(32).toString("base64") };
    expect(reasonOf(() => openLogin(sealed, owner, other))).toBe("other_key");
    expect(reasonOf(() => openLogin(sealed, owner, {}))).toBe("no_key");
    const bytes = Buffer.from(sealed.sealed, "base64");
    bytes[bytes.length - 1] = (bytes.at(-1) ?? 0) ^ 1;
    const broken = { ...sealed, sealed: bytes.toString("base64") };
    expect(reasonOf(() => openLogin(broken, owner, env))).toBe("damaged");
  });

  it("una llave corta o mal copiada no sirve", () => {
    for (const raw of [
      "",
      "corta",
      randomBytes(16).toString("base64"),
      `${env.SUPPLIER_SECRET_KEY}x`,
    ]) {
      expect(canSeal({ SUPPLIER_SECRET_KEY: raw })).toBe(false);
    }
    expect(canSeal(env)).toBe(true);
  });
});
