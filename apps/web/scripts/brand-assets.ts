/**
 * Genera los archivos del logo desde `components/brand-paths.ts`:
 * `node scripts/brand-assets.ts` (desde apps/web). Los íconos PNG salen del Chromium de Playwright.
 */
import { mkdirSync, writeFileSync } from "node:fs";

import { chromium } from "playwright-core";

import { HORIZONTAL, MARK, STACKED } from "../components/brand-paths.ts";

type Box = { x: number; y: number; width: number; height: number };
const mark = (stroke: number = MARK.stroke): string =>
  `<path d="${MARK.lines}" fill="none" stroke="currentColor" stroke-width="${stroke}"/>` +
  `<path d="${MARK.stub}" fill="currentColor"/>`;
const words = (letters: typeof STACKED.letters): string =>
  `<g fill="currentColor" fill-rule="evenodd">${letters
    .map(({ d, x, y }) => `<path d="${d}" transform="translate(${x} ${y})"/>`)
    .join("")}</g>`;
const svg = (box: Box, colour: string, body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.x} ${box.y} ${box.width} ${box.height}" ` +
  `color="${colour}"><title>ArquiAgent</title>${body}</svg>\n`;

/** El isotipo blanco sobre negro, en un cuadrado con aire alrededor. */
function icon(air: number, radius: number, stroke: number): string {
  const side = MARK.box.height * (1 + air * 2);
  const x = MARK.box.x + MARK.box.width / 2 - side / 2;
  const y = MARK.box.y + MARK.box.height / 2 - side / 2;
  const back = `<rect x="${x}" y="${y}" width="${side}" height="${side}" rx="${side * radius}" fill="#000"/>`;
  return svg({ x, y, width: side, height: side }, "#fff", back + mark(stroke));
}

mkdirSync("public/brand", { recursive: true });
const shapes = [
  ["isotipo", MARK.box, mark()],
  ["logo", STACKED.box, mark() + words(STACKED.letters)],
  ["logo-horizontal", HORIZONTAL.box, mark() + words(HORIZONTAL.letters)],
] as const;
for (const [name, box, body] of shapes) {
  writeFileSync(`public/brand/${name}-blanco.svg`, svg(box, "#fff", body));
  writeFileSync(`public/brand/${name}-negro.svg`, svg(box, "#000", body));
}
// En la pestaña mide 16 a 32 px: la línea va más gruesa para que no se pierda.
writeFileSync("app/icon.svg", icon(0.1, 0.16, 34));

// El iPad recorta las esquinas solo: el fondo llega al borde.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const page = await browser.newPage({ viewport: { width: 180, height: 180 } });
await page.setContent(`<style>*{margin:0}svg{display:block}</style>${icon(0.24, 0, 28)}`);
await page.screenshot({ path: "app/apple-icon.png" });
await browser.close();
