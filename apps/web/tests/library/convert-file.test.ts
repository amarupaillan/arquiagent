import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { convertFile } from "../../lib/library/convert-file";
import { readDwg } from "../../lib/library/read-dwg";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dwg-"));
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

/** Un programa de mentira en lugar de Python: anota el pedido y contesta lo que se le diga. */
function python(answer: string, code = 0): string {
  const path = join(dir, "python");
  writeFileSync(
    path,
    `#!/bin/sh\ncat > "${dir}/pedido"\nenv > "${dir}/env"\nprintf '%s' '${answer}'\nexit ${code}\n`,
  );
  chmodSync(path, 0o700);
  return path;
}
const DWG = new TextEncoder().encode("AC1032 prueba");
/** Un triángulo de 600 x 400 a 900 mm de alto. */
const PARTS = JSON.stringify({
  meshes: [
    {
      color: [0.5, 0.5, 0.5],
      position: Buffer.from(
        new Float32Array([0, 0, 900, 600, 0, 900, 600, 400, 900]).buffer,
      ).toString("base64"),
    },
  ],
  step: null,
});

describe("el 3D de un DWG", () => {
  it("queda en un GLB en metros, de pie y sin tocar el original", async () => {
    vi.stubEnv("CAD_PYTHON", python(PARTS));
    vi.stubEnv("SECRETO_DE_PRUEBA", "no-debe-salir");
    const glb = await convertFile(DWG, "dwg", null);
    const view = Buffer.from(glb!);
    const json = JSON.parse(view.subarray(20, 20 + view.readUInt32LE(12)).toString()) as {
      accessors: Array<{ min?: number[]; max?: number[] }>;
    };
    expect(json.accessors[0]?.min?.map((n) => +n.toFixed(3))).toEqual([0, 0.9, -0.4]);
    expect(json.accessors[0]?.max?.map((n) => +n.toFixed(3))).toEqual([0.6, 0.9, 0]);
    // El archivo y la carpeta se borran, y el programa no recibe las claves del servidor.
    const { path } = JSON.parse(readFileSync(join(dir, "pedido"), "utf8")) as { path: string };
    expect(existsSync(path)).toBe(false);
    expect(readFileSync(join(dir, "env"), "utf8")).not.toContain("no-debe-salir");
  });

  it("avisa cuando el equipo quedó con caras o sólidos de menos", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const answer = (lostSolids: number, lostFaces: number): string =>
      JSON.stringify({ ...JSON.parse(PARTS), read: { solids: 3, lostSolids, lostFaces } });
    vi.stubEnv("CAD_PYTHON", python(answer(0, 0)));
    expect(await convertFile(DWG, "dwg", null)).not.toBeNull();
    expect(warn).not.toHaveBeenCalled();
    vi.stubEnv("CAD_PYTHON", python(answer(1, 20)));
    expect(await convertFile(DWG, "dwg", null)).not.toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('"lost":21'));
  });

  it("avisa cuando el archivo no dice en qué unidad está", async () => {
    for (const unitless of [true, false]) {
      const read = { solids: 3, lostSolids: 0, lostFaces: 0, unitless };
      vi.stubEnv("CAD_PYTHON", python(JSON.stringify({ ...JSON.parse(PARTS), read })));
      const told: string[] = [];
      await convertFile(DWG, "dwg", null, (said) => told.push(said));
      expect(told).toEqual(unitless ? ["unitless"] : []);
    }
  });

  it("dice por qué no, y el producto se guarda igual", async () => {
    for (const why of ["flat", "too_heavy", "damaged"]) {
      const fake = python(JSON.stringify({ why }), 2);
      expect(await readDwg(DWG, fake)).toEqual({ why });
      vi.stubEnv("CAD_PYTHON", fake);
      const told: string[] = [];
      expect(await convertFile(DWG, "dwg", null, (said) => told.push(said))).toBeNull();
      expect(told).toEqual([{ flat: "flat", too_heavy: "heavy", damaged: "broken" }[why]]);
    }
    expect(await readDwg(DWG, python("nada", 2))).toEqual({ why: "damaged" });
  });

  it("si falta el programa no es culpa del archivo", async () => {
    await expect(readDwg(DWG, join(dir, "no-existe"))).rejects.toThrow();
    await expect(readDwg(DWG, python("", 1))).rejects.toThrow();
    vi.stubEnv("CAD_PYTHON", join(dir, "no-existe"));
    expect(await convertFile(DWG, "dwg", null)).toBeNull();
  });

  const real = resolve(process.cwd(), "../../.venv/bin/python");
  it.skipIf(!existsSync(real))(
    "con el programa de verdad, un archivo malo se rechaza",
    async () => {
      expect(await readDwg(DWG, real)).toEqual({ why: "damaged" });
    },
  );
});
