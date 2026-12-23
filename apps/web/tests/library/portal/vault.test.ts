import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, expect, it } from "vitest";

import { createVault } from "../../../lib/library/portal/vault";

const ORG = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const SITE = "example.com";
const ACCOUNT = {
  user: "persona@prueba.invalid",
  password: " clave de prueba ñ ",
  login: "https://portal.example.com/ingreso",
};
let root = "";
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "vault-"));
});
afterEach(() => rm(root, { recursive: true }));
const make = (key = "llave") =>
  createVault({ dir: join(root, "datos"), keyFile: join(root, key, "accounts.key") });
const book = () => join(root, "datos", "suppliers", `${ORG}.json`);

it("la clave vuelve igual para ingresar, y a la pantalla no sale", async () => {
  const vault = make();
  const view = await vault.connect(ORG, SITE, ACCOUNT, "ana");
  expect(view).toMatchObject({ connected: true, state: "new" });
  expect(JSON.stringify(view)).not.toMatch(/clave de prueba|persona@/);
  expect(await make().secret(ORG, SITE)).toEqual(ACCOUNT);
});

it("en el disco no queda nada legible, y solo lo lee su dueño", async () => {
  await make().connect(ORG, SITE, ACCOUNT, "ana");
  expect(await readFile(book(), "utf8")).not.toMatch(/clave de prueba|persona@/);
  expect(await readdir(join(root, "datos", "suppliers"))).toEqual([`${ORG}.json`]);
  for (const file of [book(), join(root, "llave", "accounts.key")]) {
    expect((await stat(file)).mode & 0o777).toBe(0o600);
  }
});

it("copiada a otro sitio, a otra organización o con otra llave, no se abre", async () => {
  const vault = make();
  await vault.connect(ORG, SITE, ACCOUNT, "ana");
  await make("otra").connect(OTHER, SITE, ACCOUNT, "ana");
  expect(await make("otra").secret(ORG, SITE)).toBeNull();
  expect(await make("sin-llave").secret(ORG, SITE)).toBeNull();
  const text = await readFile(book(), "utf8");
  const { writeFile } = await import("node:fs/promises");
  await writeFile(book(), text.replace(SITE, "otro.com"));
  expect(await vault.secret(ORG, "otro.com")).toBeNull();
  await writeFile(book().replace(ORG, OTHER), text);
  expect(await vault.secret(OTHER, SITE)).toBeNull();
});

it("quitar la cuenta borra la clave, y dos cambios a la vez no se pisan", async () => {
  const vault = make();
  await Promise.all([
    vault.connect(ORG, SITE, ACCOUNT, "ana"),
    vault.connect(ORG, "otro.com", ACCOUNT, "ana"),
    vault.note(ORG, SITE, { termsBy: "ana" }),
  ]);
  expect(await vault.disconnect(ORG, SITE)).toMatchObject({ connected: false });
  expect(await vault.secret(ORG, SITE)).toBeNull();
  expect(JSON.parse(await readFile(book(), "utf8"))[SITE].secret).toBeNull();
  expect(await vault.secret(ORG, "otro.com")).toEqual(ACCOUNT);
});
