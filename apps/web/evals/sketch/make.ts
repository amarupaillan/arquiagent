/**
 * Dibuja los croquis de respuesta conocida y los guarda como fotos.
 *
 *   node apps/web/evals/sketch/make.ts <carpeta> [--only a01] [--hard] [--seed otra]
 *
 * `--hard` saca la misma foto mal tomada. `--seed` dibuja los mismos croquis con otra letra, otro papel y otra cámara. Deja por croquis un .jpg y un .txt (la explicación). La verdad está en `truth/` (en git) y se
 * reescribe aquí (después, `npx prettier --write apps/web/evals/sketch/truth`). Usa el Chromium de Playwright, o Chrome si ese no está.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { chromium } from "@playwright/test";

import { photoPage } from "./draw.ts";
import { SKETCHES } from "./plans.ts";
import { truthOf } from "./spec.ts";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    only: { type: "string" },
    browser: { type: "string" },
    hard: { type: "boolean", default: false },
    seed: { type: "string", default: "" },
  },
});
const folder = positionals[0];
if (folder === undefined) {
  console.error("Falta la carpeta donde guardar las fotos.");
  process.exit(1);
}
const out = resolve(folder);
const truths = join(import.meta.dirname, "truth");
mkdirSync(out, { recursive: true });
mkdirSync(truths, { recursive: true });

const browser = await chromium
  .launch(values.browser ? { executablePath: values.browser } : {})
  .catch(() => chromium.launch({ channel: "chrome" }));
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1200 } });
  for (const spec of SKETCHES) {
    if (values.only !== undefined && !spec.id.startsWith(values.only)) continue;
    await page.setContent(photoPage(spec, values.hard, values.seed));
    await page.screenshot({
      path: join(out, `${spec.id}.jpg`),
      type: "jpeg",
      quality: values.hard ? 38 : 72,
    });
    writeFileSync(join(out, `${spec.id}.txt`), `${spec.said}\n`);
    writeFileSync(join(truths, `${spec.id}.json`), `${JSON.stringify(truthOf(spec), null, 2)}\n`);
  }
} finally {
  await browser.close();
}
