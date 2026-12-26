import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { readSectionDxf } from "../lib/section/read-dxf.ts";

const PYTHON = resolve(import.meta.dirname, "../../../.venv/bin/python");

describe.skipIf(!existsSync(PYTHON))("el lector de cortes en DXF (necesita Python)", () => {
  it("un archivo que no es DXF se rechaza con palabras", async () => {
    const bytes = new TextEncoder().encode("hola");
    await expect(readSectionDxf(bytes, { CAD_PYTHON: PYTHON })).rejects.toMatchObject({
      status: 422,
    });
  });
});
