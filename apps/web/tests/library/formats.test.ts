import { readFileSync } from "node:fs";
import { join } from "node:path";

import { FORMATS } from "@arquiagent/model-convert";
import { expect, it } from "vitest";

import { ACCEPTED, formatByExtension, LIBRARY_FORMATS } from "../../lib/library/formats";
import { kindOfFile } from "../../lib/library/intake/sort";

const models = LIBRARY_FORMATS.filter(({ use }) => use === "model");

it("dice que abre lo que el convertidor abre, y nada más", () => {
  const opened = models.filter(({ state }) => state === "opens" || state === "partial");
  // El GLB no se convierte, y el DWG y el DXF los lee otro programa.
  expect(opened.map(({ extensions }) => extensions[0]).sort()).toEqual(
    [...FORMATS, "glb", "dwg", "dxf"].sort(),
  );
});

it("el botón acepta lo mismo que se reparte, y lo demás se rechaza con qué hacer", () => {
  for (const { extensions, use, state, instead } of LIBRARY_FORMATS) {
    for (const extension of extensions) {
      expect(ACCEPTED.split(",").includes(`.${extension}`), extension).toBe(state !== "no");
      const kind = kindOfFile(`Marca/HL-600.${extension.toUpperCase()}`);
      if (use === "package") continue;
      if (state === "no")
        expect(kind, extension).toEqual({ why: expect.stringContaining(instead!) });
      else expect(kind, extension).toBe(use);
    }
  }
  const all = LIBRARY_FORMATS.flatMap(({ extensions }) => extensions);
  expect(new Set(all).size).toBe(all.length);
  expect(formatByExtension("exe")).toBeNull();
});

it("el documento nombra todos los formatos", () => {
  const text = readFileSync(
    join(import.meta.dirname, "../../../../docs/catalogo/formatos.md"),
    "utf8",
  );
  for (const { extensions } of LIBRARY_FORMATS) expect(text).toContain(extensions[0].toUpperCase());
});
