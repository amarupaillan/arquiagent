/**
 * Builds the invented L kitchen with the real model, through the subscription of Claude Code.
 *
 *   node scripts/l-kitchen.ts <out-dir> [--solo-fotos]
 *
 * With --solo-fotos it only draws the photos. Otherwise it asks Opus, 1 to 3 calls; the answer
 * stays in <out-dir>/cache, so running it again does not ask.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ANTHROPIC_PRICES, createClaudeCliProvider, createMeteredAi } from "@arquiagent/ai-adapter";
import { ScanGeometry } from "@arquiagent/scan-contract";
import { fileCache, modelFromScan } from "../src/index.ts";
import { photograph } from "./photos.ts";

const MM_PER_UNIT = 1250;
const [folder, only] = process.argv.slice(2);
if (!folder || (only !== undefined && only !== "--solo-fotos")) {
  console.error("Uso: node scripts/l-kitchen.ts <carpeta-de-salida> [--solo-fotos]");
  process.exit(1);
}
const outDir = resolve(folder);
mkdirSync(outDir, { recursive: true });

const fixture = new URL("../../scan-contract/fixtures/geometry-l-kitchen.json", import.meta.url);
const { geometry, images } = photograph(
  ScanGeometry.parse(JSON.parse(readFileSync(fixture, "utf8"))),
  MM_PER_UNIT,
);
for (const { id, bytes } of images) writeFileSync(join(outDir, `${id}.png`), bytes);
writeFileSync(join(outDir, "geometry.json"), JSON.stringify(geometry, null, 2));
for (const { id, sees } of geometry.photos) console.log(`${id}: ${sees.join(" ")}`);
if (only) process.exit(0);

const ai = createMeteredAi({
  provider: createClaudeCliProvider({ timeoutMs: 600_000 }),
  prices: ANTHROPIC_PRICES,
  sink: { record: (entry) => void console.log("llamada:", JSON.stringify(entry)) },
});
const start = Date.now();
const result = await modelFromScan(
  {
    geometry,
    scale: { mm_per_unit: MM_PER_UNIT, relative_error: 0.004, referencia: "r1" },
    photos: images,
    outDir,
  },
  { ai, meta: { orgId: "org-inventada" }, cache: fileCache(join(outDir, "cache")) },
);
writeFileSync(join(outDir, "result.json"), JSON.stringify(result, null, 2));
console.log(JSON.stringify({ avisos: result.avisos, ai: result.ai }, null, 2));
for (const { id, nombre, x, y } of result.equipos) console.log(`${id}: ${nombre} (${x}, ${y})`);
for (const { tipo, x, y, altura, muro } of result.instalaciones) {
  console.log(
    `${tipo}: (${x}, ${y}) a ${altura.mm} mm, ${muro === undefined ? "piso" : `muro ${muro}`}`,
  );
}
console.log(`${Math.round((Date.now() - start) / 1000)} s. Vista previa: ${result.previewPath}`);
