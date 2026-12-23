import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildPackage, PACKAGE_DIR, PACKAGES } from "../scripts/build-package.ts";
import { migrationFiles } from "../scripts/local-db.ts";

// La 20261222150000 (cuentas) está reservada para otra parte y va antes que los escaneos.
const RESERVED = "20261222150000_accounts.sql";
const scans = PACKAGES.find((p) => p.apply === "escaneo-aplicar.sql")!;
let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "arquiagent-migrations-"));
  for (const file of await migrationFiles()) {
    if (!basename(file).startsWith("20261222150000"))
      await copyFile(file, join(dir, basename(file)));
  }
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("paquetes para Supabase", () => {
  it("cada archivo está al día con sus migraciones", async () => {
    for (const p of PACKAGES) {
      expect(await readFile(join(PACKAGE_DIR, p.apply), "utf8"), p.apply).toBe(
        await buildPackage(p),
      );
    }
  });

  it("los escaneos no arrastran la migración reservada, y la piden por su nombre", async () => {
    const without = await buildPackage(scans, dir);
    expect(without).not.toContain("Falta aplicar antes");
    await writeFile(join(dir, RESERVED), "create table public.reserved_marker (id int);\n");
    const sql = await buildPackage(scans, dir);
    expect(sql).not.toContain("reserved_marker");
    expect(sql.match(/^-- ════ .*$/gm)).toEqual(["-- ════ 20261222160000_levanta_scan.sql ════"]);
    expect(sql).toContain(`Falta aplicar antes ${RESERVED}`);
  });
});
