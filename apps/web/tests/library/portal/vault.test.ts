import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { demoClient } from "../../../lib/demo/client";
import { DEMO_ORG, DEMO_USER } from "../../../lib/demo/store";
import { scrub, textCarries, urlCarries } from "../../../lib/library/portal/leak";
import { createVault } from "../../../lib/library/portal/vault";
import type { Db } from "../../../lib/plans/store";

// Los permisos de verdad se prueban en `supabase/tests/supplier-account.test.ts`.
const ORG = DEMO_ORG.id;
const SITE = "example.com";
const ACCOUNT = {
  user: "persona@prueba.invalid",
  password: " clave de prueba ñ ",
  login: "https://portal.example.com/ingreso",
};
let root = "";
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "vault-"));
  vi.stubEnv("ARQUIAGENT_DEMO", "1");
  vi.stubEnv("ARQUIAGENT_DEMO_DIR", root);
  for (const domain of [SITE, "otro.com"]) {
    await demoClient().from("source_allowlist").insert({ org_id: ORG, domain, purpose: "catalog" });
  }
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true });
});
const make = (key = "llave", db = demoClient() as Db) =>
  createVault({ db, userId: DEMO_USER.id, keyFile: join(root, key, "accounts.key") });
const base = () => join(root, "db.json");

it("la clave vuelve igual para ingresar, y a la pantalla no sale", async () => {
  const vault = make();
  const view = await vault.connect(ORG, SITE, ACCOUNT);
  expect(view).toMatchObject({ connected: true, state: "new" });
  expect(JSON.stringify(view)).not.toMatch(/clave de prueba|persona@|"data"/);
  expect(await make().secret(ORG, SITE)).toEqual(ACCOUNT);
});

it("en la base no queda nada legible, y la llave está fuera y solo la lee su dueño", async () => {
  await make().connect(ORG, SITE, ACCOUNT);
  expect(await readFile(base(), "utf8")).not.toMatch(/clave de prueba|persona@/);
  const key = join(root, "llave", "accounts.key");
  expect((await stat(key)).mode & 0o777).toBe(0o600);
  expect(await readFile(base(), "utf8")).not.toContain((await readFile(key)).toString("base64"));
});

it("con otra llave, o si alguien cambia la fila en la base, no se abre", async () => {
  const vault = make();
  await vault.connect(ORG, SITE, ACCOUNT);
  expect(await make("otra").secret(ORG, SITE)).toBeNull();
  const text = await readFile(base(), "utf8");
  // Otra página de ingreso: la clave se escribiría en un sitio ajeno.
  await writeFile(base(), text.replace(ACCOUNT.login, "https://portal.ladron.test/ingreso"));
  expect(await vault.secret(ORG, SITE)).toBeNull();
  await writeFile(base(), text.replace(`"site": "${SITE}"`, '"site": "otro.com"'));
  expect(await vault.view(ORG, "otro.com")).toMatchObject({ connected: true });
  expect(await vault.secret(ORG, "otro.com")).toBeNull();
});

it("quitar la cuenta borra la clave, y dos cambios a la vez no se pisan", async () => {
  const vault = make();
  await Promise.all([
    vault.connect(ORG, SITE, ACCOUNT),
    vault.connect(ORG, "otro.com", ACCOUNT),
    vault.note(ORG, SITE, { terms: true }),
  ]);
  expect(await vault.disconnect(ORG, SITE)).toMatchObject({ connected: false });
  expect((await vault.view(ORG, SITE)).termsAt).not.toBeNull();
  expect(await vault.secret(ORG, SITE)).toBeNull();
  expect(await vault.secret(ORG, "otro.com")).toEqual(ACCOUNT);
  await demoClient().from("source_allowlist").delete().eq("domain", "otro.com");
  expect(await vault.secret(ORG, "otro.com")).toBeNull();
});

it("sin la tabla lo dice, y no registra lo que se iba a guardar", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const error = { code: "PGRST205", message: `falta ${ACCOUNT.password}` };
  const query: object = new Proxy(
    {},
    {
      get: (_, name) =>
        name === "then"
          ? (done: (value: unknown) => void) => done({ data: null, error })
          : () => query,
    },
  );
  const vault = make("llave", { from: () => query } as unknown as Db);
  await expect(vault.connect(ORG, SITE, ACCOUNT)).rejects.toMatchObject({ code: "NO_TABLE" });
  expect(JSON.stringify(log.mock.calls)).not.toContain(ACCOUNT.password);
  log.mockRestore();
});

it("reconoce la clave en una dirección, sin confundir palabras comunes", () => {
  const at = (path: string, password: string) =>
    urlCarries(new URL(path, "https://portal.example.com"), password);
  expect(at("/a?p=S%C3%A9+creta%2F1", "Sé creta/1")).toBe(true);
  expect(at("/x/Secreta123/y", "Secreta123")).toBe(true);
  expect(at("/ingreso?k=portal", "portal")).toBe(true);
  // El nombre del sitio y una palabra del catálogo no son la clave.
  expect(at("/ingreso", "portal")).toBe(false);
  expect(at("/marca-prueba/horno", "prueba")).toBe(false);
  expect(textCarries("Marca de prueba", "prueba")).toBe(false);
  expect(scrub("[a](https://x.com/?k=Secreta123) y Secreta123", "Secreta123")).toBe("[a]() y •••");
});
