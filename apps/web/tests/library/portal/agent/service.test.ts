import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { Member } from "../../../../lib/auth/session";
import { demoClient } from "../../../../lib/demo/client";
import { DEMO_ORG, DEMO_USER } from "../../../../lib/demo/store";
import { demoIdentify, demoWeb } from "../../../../lib/library/demo";
import {
  connectAccount,
  deskOf,
  findModels,
  startRun,
} from "../../../../lib/library/portal/service";
import { accountsOf } from "../../../../lib/library/portal/accounts";
import { quoteSearch, searchProducts } from "../../../../lib/library/store";
import type { Db } from "../../../../lib/plans/store";

const member = { userId: DEMO_USER.id, orgId: DEMO_ORG.id, role: "architect" } as Member;
const login = { user: "compras", password: "secreta", login: "https://portal.example.com/ingreso" };
let dir: string;
let db: Db;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "service-"));
  vi.stubEnv("ARQUIAGENT_DEMO", "1");
  vi.stubEnv("ARQUIAGENT_DEMO_DIR", dir);
  db = demoClient() as Db;
  await db
    .from("source_allowlist")
    .insert({ org_id: member.orgId, domain: "truemfg.com", purpose: "catalog", name: "True" });
});
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe("pedir los 3D desde la pantalla", () => {
  it("no parte sin confirmar las condiciones, y con True pide además quién dio el permiso", async () => {
    const desk = await connectAccount(db, member, "truemfg.com", login);
    expect(JSON.stringify(desk)).not.toMatch(/secreta|compras/);
    const ask = (input: { allowed: boolean; permission?: string }) =>
      findModels(db, member, "truemfg.com", { said: "refrigerador", retry: false, ...input });
    await expect(ask({ allowed: false })).rejects.toMatchObject({ code: "TERMS" });
    await expect(ask({ allowed: true })).rejects.toMatchObject({ code: "WRITTEN" });
    await expect(ask({ allowed: true, permission: "sí" })).rejects.toMatchObject({
      code: "WRITTEN",
    });
    // Traer las fichas pide lo mismo.
    const crawl = {
      limit: 5,
      useAccount: false,
      fresh: false,
      catalog: null,
      allowed: true,
      retry: false,
    } as const;
    await expect(startRun(db, member, "truemfg.com", crawl)).rejects.toMatchObject({
      code: "WRITTEN",
    });
    expect((await deskOf(db, member, "truemfg.com")).account.termsAt).toBeNull();

    const permission = "correo de Ana Soto, 5 de enero";
    const started = await ask({ allowed: true, permission });
    expect(started.account).toMatchObject({ permission });
    expect(started.models).toMatchObject({ said: "refrigerador" });
    // En la demostración no se sale a internet.
    await vi.waitFor(async () =>
      expect((await deskOf(db, member, "truemfg.com")).models?.problem?.code).toBe("DEMO"),
    );
  });

  it("si no quedó claro si la clave sirvió, no la manda de nuevo sin preguntar", async () => {
    const permission = "correo de Ana Soto, 5 de enero";
    const ask = (retry: boolean) =>
      findModels(db, member, "truemfg.com", { said: "horno", allowed: true, permission, retry });
    await accountsOf(db, member).note(member.orgId, "truemfg.com", { state: "tried" });
    await expect(ask(false)).rejects.toMatchObject({ code: "RETRY" });
    await expect(ask(true)).resolves.toBeDefined();
    await vi.waitFor(async () =>
      expect((await deskOf(db, member, "truemfg.com")).models?.step).toBe("failed"),
    );
    // El código sí se puede escribir aquí.
    await accountsOf(db, member).note(member.orgId, "truemfg.com", { state: "code" });
    await expect(ask(false)).resolves.toBeDefined();
  });

  it("una empresa que no está en la lista no se toca", async () => {
    await expect(
      findModels(db, member, "otra.com", { said: "horno", allowed: true, retry: false }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("precio de lo que se buscó", () => {
  const outside = { web: demoWeb, identify: demoIdentify, haven: async () => [] };
  it("con una foto viene junto, y por nombre se pide aparte", async () => {
    const photo = await searchProducts(
      db,
      member,
      { text: "", photo: new Uint8Array([1]) },
      outside as never,
    );
    expect(photo.query).toContain("silla");
    expect(photo.quote).toMatchObject({
      state: "ok",
      estimate: {
        basis: "similar",
        tax: "net",
        low: 4_190_000,
        typical: 4_580_000,
        high: 4_890_000,
      },
    });
    expect(photo.quote?.estimate?.offers).toHaveLength(3);
    const words = await searchProducts(
      db,
      member,
      { text: "horno combi", photo: null },
      outside as never,
    );
    expect(words.quote).toBeNull();
    expect((await quoteSearch(db, member, words.id, outside)).state).toBe("ok");
    await expect(
      quoteSearch(db, { ...member, orgId: "otra" } as Member, words.id, outside),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
