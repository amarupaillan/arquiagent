/**
 * Contact sheet of the finishes, to look at them: node scripts/swatches.ts <out.png> [text]
 * Each swatch is 1200 mm of the finish and, beside it, 200 mm up close, under a plain studio
 * light. With a text, only the keys that contain it. Prints the order, row by row.
 */
import { writeFileSync } from "node:fs";
import { deflateSync, crc32 } from "node:zlib";
import { MATERIALS } from "../src/materials.ts";
import { drawPattern } from "../src/patterns.ts";
import type { Material } from "../src/scene.ts";

const [out, filter = ""] = process.argv.slice(2);
if (!out) throw new Error("Usage: node scripts/swatches.ts <out.png> [text]");

const SIDE = 250;
const GAP = 14;
const COLUMNS = 3;
const list = Object.values(MATERIALS).filter((m) => m.key.includes(filter));
const rows = Math.ceil(list.length / COLUMNS);
const cellW = SIDE * 2 + 4 + GAP;
const width = COLUMNS * cellW + GAP;
const height = rows * (SIDE + GAP) + GAP;
const sheet = Buffer.alloc(width * height * 3, 70);

const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const srgb = (c: number): number =>
  255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.min(1, c) ** (1 / 2.4) - 0.055);

/** Bright window in front and above, softened by the roughness. */
function reflected(ry: number, rough: number): number {
  const spread = 0.12 + rough;
  return 0.35 + 0.9 * Math.exp(-(((ry - 0.25) / spread) ** 2));
}

function paint(m: Material, x0: number, y0: number, mmPerPx: number): void {
  const tile = m.texture?.tile_mm ?? { w: 1000, h: 1000 };
  const img = drawPattern(m, Math.max(tile.w, tile.h) / mmPerPx);
  for (let y = 0; y < SIDE; y += 1) {
    for (let x = 0; x < SIDE; x += 1) {
      const at = (v: number, size: number, n: number) =>
        Math.min(n - 1, Math.floor((((v * mmPerPx) % size) / size) * n));
      const o = (at(y, tile.h, img.height) * img.width + at(x, tile.w, img.width)) * 4;
      const read = (a: Uint8ClampedArray | undefined, k: number, or: number) => a?.[o + k] ?? or;
      const nx = read(img.normal, 0, 127.5) / 127.5 - 1;
      const ny = read(img.normal, 1, 127.5) / 127.5 - 1;
      const nz = read(img.normal, 2, 255) / 127.5 - 1;
      const rough = read(img.roughness, 1, m.roughness * 255) / 255;
      const light = 0.12 + 0.88 * Math.max(0, (-0.35 * nx + 0.45 * ny + 0.82 * nz) / 0.82);
      const mirror = reflected(2 * ny * nz + 0.5 - y / SIDE, rough);
      // Glass is shown over a black and white board.
      const board = (Math.floor(x / 25) + Math.floor(y / 25)) % 2 ? 0.7 : 0.1;
      for (let k = 0; k < 3; k += 1) {
        const c = linear(read(img.color, k, 255) / 255);
        const lit = m.metalness * c * mirror + (1 - m.metalness) * (c * light + 0.012 * mirror);
        const a = m.opacity ?? 1;
        sheet[((y0 + y) * width + x0 + x) * 3 + k] = srgb(lit * a + board * (1 - a));
      }
    }
  }
}

list.forEach((m, i) => {
  const x0 = GAP + (i % COLUMNS) * cellW;
  const y0 = GAP + Math.floor(i / COLUMNS) * (SIDE + GAP);
  paint(m, x0, y0, 1200 / SIDE);
  paint(m, x0 + SIDE + 4, y0, 200 / SIDE);
  process.stdout.write(`${Math.floor(i / COLUMNS) + 1}.${(i % COLUMNS) + 1} ${m.key}\n`);
});

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const result = Buffer.alloc(body.length + 8);
  result.writeUInt32BE(data.length, 0);
  body.copy(result, 4);
  result.writeUInt32BE(crc32(body), body.length + 4);
  return result;
}
const header = Buffer.alloc(13);
header.writeUInt32BE(width, 0);
header.writeUInt32BE(height, 4);
header.set([8, 2, 0, 0, 0], 8);
const raw = Buffer.alloc((width * 3 + 1) * height);
for (let y = 0; y < height; y += 1) {
  sheet.copy(raw, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3);
}
writeFileSync(
  out,
  Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]),
);
