import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it, vi } from "vitest";

/** El conversor de verdad. Node no carga un .wasm como módulo: aquí se arma a mano. */
vi.mock("dwgpdf", async () => {
  const folder = fileURLToPath(new URL("../../node_modules/dwgpdf/pkg/", import.meta.url));
  const glue = (await import(/* @vite-ignore */ `${folder}dwgpdf_bg.js`)) as {
    __wbg_set_wasm: (exports: object) => void;
  };
  const wasm = new WebAssembly.Module(readFileSync(`${folder}dwgpdf_bg.wasm`));
  const { exports } = new WebAssembly.Instance(wasm, {
    "./dwgpdf_bg.js": glue as unknown as WebAssembly.ModuleImports,
  });
  glue.__wbg_set_wasm(exports);
  (exports.__wbindgen_start as (() => void) | undefined)?.();
  return glue;
});

const { dwfToPdf, RESIZED } = await import("../../lib/imports/dwf");

describe("DWF", () => {
  it("pasa a PDF y avisa que el tamaño de la hoja no es el real", async () => {
    const lines = ["(DWF V00.34)", "C 1", "L 0,0 1000,0", "L 1000,0 1000,800", "(EndOfDWF)"];
    const pdf = await dwfToPdf(new File([lines.join("\n")], "planta.dwf"));
    const text = Buffer.from(await pdf.arrayBuffer()).toString("latin1");
    expect(text.startsWith("%PDF-")).toBe(true);
    expect(text).toContain(RESIZED);
    expect(pdf.name).toBe("planta.dwf");
  });

  it("un DWF dañado falla y no se cuelga", async () => {
    await expect(dwfToPdf(new File(["(DWF V06.00)basura"], "x.dwf"))).rejects.toBeDefined();
  });
});
