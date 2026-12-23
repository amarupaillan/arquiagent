import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildPackage, PACKAGE_DIR, PACKAGES } from "../scripts/build-package.ts";
import { migrationFiles } from "../scripts/local-db.ts";

describe("paquetes para Supabase", () => {
  it("cada archivo está al día con sus migraciones", async () => {
    for (const p of PACKAGES) {
      expect(await readFile(join(PACKAGE_DIR, p.apply), "utf8"), p.apply).toBe(
        await buildPackage(p),
      );
    }
  });

  it("ninguna migración repite la hora de otra, que es lo que la identifica", async () => {
    const versions = (await migrationFiles()).map((f) => basename(f).slice(0, 14));
    expect(new Set(versions).size).toBe(versions.length);
  });

  it("el de los escaneos trae solo su migración", async () => {
    const scans = PACKAGES.find((p) => p.apply === "escaneo-aplicar.sql")!;
    const sql = await buildPackage(scans);
    expect(sql.match(/^-- ════ .*$/gm)).toEqual(["-- ════ 20261223160000_levanta_scan.sql ════"]);
  });
});
