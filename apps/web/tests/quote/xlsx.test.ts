import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, inflateRawSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import type { Item } from "../../lib/quote/lines";
import { quoteOf } from "../../lib/quote/lines";
import { quoteWorkbook } from "../../lib/quote/xlsx";

/** Lee el zip por sus cabeceras, comprobando el CRC como lo hace Excel. */
function unzip(bytes: Uint8Array): Map<string, string> {
  const data = Buffer.from(bytes);
  const files = new Map<string, string>();
  let at = 0;
  while (data.readUInt32LE(at) === 0x04034b50) {
    const size = data.readUInt32LE(at + 18);
    const start = at + 30 + data.readUInt16LE(at + 26);
    const raw = inflateRawSync(data.subarray(start, start + size));
    expect(crc32(raw)).toBe(data.readUInt32LE(at + 14));
    files.set(data.toString("utf8", at + 30, start), raw.toString("utf8"));
    at = start + size;
  }
  expect(data.readUInt32LE(at)).toBe(0x02014b50);
  return files;
}

const item = (id: string, name: string, group: "buy" | "make"): Item => ({
  id,
  key: id,
  name,
  detail: "1,50 × 0,70 m",
  catalogId: null,
  size: [],
  group,
  stays: null,
  assumed: false,
  place: "",
});

const book = (against: number | null) =>
  quoteWorkbook({
    company: "Techline",
    name: "Cocina <Ñuñoa> & Cía",
    version: 3,
    date: "22-12-2026",
    against,
    changes: [{ id: "a", kind: "added", name: "Horno", detail: "nuevo", delta: null }],
    quote: quoteOf(
      [item("a", '=HYPERLINK("x")', "buy"), item("b", "Mes\u0000ón", "make")],
      new Map(),
      new Map([["b", { price: 100_000, group: null }]]),
    ),
  });

describe("Excel de la cotización", () => {
  const files = unzip(book(2));
  const sheet = files.get("xl/worksheets/sheet1.xml") ?? "";

  it("lleva fórmulas con su resultado, para que cambiar un precio recalcule", () => {
    expect(sheet).toMatch(/<f>IF\(E\d+=&quot;&quot;,&quot;&quot;,A\d+\*E\d+\)<\/f><v>100000<\/v>/);
    expect(sheet).toMatch(/<f>SUM\(F\d+:F\d+\)<\/f><v>100000<\/v>/);
    expect(sheet).toMatch(/<f>ROUND\(F\d+\*0.19,0\)<\/f><v>19000<\/v>/);
    expect(sheet).toContain("Total parcial");
  });

  it("un nombre nunca es una fórmula ni rompe el archivo", () => {
    expect(sheet).toContain('<t xml:space="preserve">=HYPERLINK(&quot;x&quot;)</t>');
    expect(sheet).not.toContain("<f>=HYPERLINK");
    expect(sheet).toContain("Cocina &lt;Ñuñoa&gt; &amp; Cía");
    expect(sheet).toContain("Mesón");
  });

  it("trae los cambios en otra hoja, si hay con qué comparar", () => {
    expect(files.get("xl/worksheets/sheet2.xml")).toContain("Falta un precio");
    expect(unzip(book(null)).has("xl/worksheets/sheet2.xml")).toBe(false);
  });

  it.runIf(process.platform !== "win32")("lo abre un descompresor de verdad", () => {
    const folder = mkdtempSync(join(tmpdir(), "cotizacion-"));
    try {
      const path = join(folder, "c.xlsx");
      writeFileSync(path, book(2));
      expect(execFileSync("unzip", ["-t", path]).toString()).toContain("No errors detected");
    } finally {
      rmSync(folder, { recursive: true });
    }
  });
});
