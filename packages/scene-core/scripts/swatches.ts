/**
 * Contact sheet of the finishes, to look at them: node scripts/swatches.ts <out.png> [what...]
 * Each swatch is 2400 mm of the finish and, beside it, 300 mm up close, under a plain studio light.
 * Without more, every material. Each `what` is a text, for the ids that contain it, or a finish with
 * what was chosen of it: "porcelanato,color=#c3c5c4,tile=200x200,joint=2,laying=herringbone".
 * Prints the order, row by row.
 */
import { writeFileSync } from "node:fs";
import { deflateSync, crc32 } from "node:zlib";
import { finishMaterial, MATERIALS } from "../src/materials.ts";
import { drawPattern } from "../src/patterns.ts";
import { Finish, type Material } from "../src/scene.ts";

const [out, ...wanted] = process.argv.slice(2);
if (!out) throw new Error("Usage: node scripts/swatches.ts <out.png> [what...]");

/** "id,color=#rrggbb,tile=200x200,joint=2,joint_color=#rrggbb,laying=brick" */
function chosen(text: string): Material[] {
  const [id = "", ...rest] = text.split(",");
  if (rest.length === 0 && !Object.hasOwn(MATERIALS, id)) {
    return Object.values(MATERIALS).filter((m) => m.key.includes(id));
  }
  const said = new Map(rest.map((part) => part.split("=") as [string, string]));
  const [w, h] = (said.get("tile") ?? "").split("x").map(Number);
  const joint = {
    ...(said.has("joint") ? { mm: Number(said.get("joint")) } : {}),
    ...(said.has("joint_color") ? { color: said.get("joint_color") } : {}),
  };
  const material = finishMaterial(
    Finish.parse({
      material: id,
      ...(said.has("color") ? { color: said.get("color") } : {}),
      ...(w && h ? { tile: { w, h } } : {}),
      ...(Object.keys(joint).length > 0 ? { joint } : {}),
      ...(said.has("laying") ? { laying: said.get("laying") } : {}),
    }),
  );
  if (!material) throw new Error(`There is no material "${id}"`);
  return [material];
}

const SIDE = 250;
const GAP = 14;
const COLUMNS = 3;
const list = wanted.length > 0 ? wanted.flatMap(chosen) : Object.values(MATERIALS);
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
  // What the viewer gets, and not more. Far away it is averaged, as the graphics card does.
  const img = drawPattern(m, Math.min(1024, Math.max(tile.w, tile.h) / mmPerPx));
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
      const mirror = reflected(2 * ny * nz + 0.5 - y / SIDE + 0.3 * nx, rough);
      const coat = (m.clearcoat ?? 0) * reflected(0.5 - y / SIDE, m.clearcoat_roughness ?? 0);
      // Glass is shown over a black and white board.
      const board = (Math.floor(x / 25) + Math.floor(y / 25)) % 2 ? 0.7 : 0.1;
      for (let k = 0; k < 3; k += 1) {
        const c = linear(read(img.color, k, 255) / 255);
        const metal = read(img.roughness, 2, m.metalness * 255) / 255;
        const lit =
          metal * c * mirror + (1 - metal) * (c * light + 0.02 * mirror) + 0.03 * (coat - 0.35);
        const a = m.opacity ?? 1;
        sheet[((y0 + y) * width + x0 + x) * 3 + k] = srgb(lit * a + board * (1 - a));
      }
    }
  }
}

list.forEach((m, i) => {
  const x0 = GAP + (i % COLUMNS) * cellW;
  const y0 = GAP + Math.floor(i / COLUMNS) * (SIDE + GAP);
  paint(m, x0, y0, 2400 / SIDE);
  paint(m, x0 + SIDE + 4, y0, 300 / SIDE);
  process.stdout.write(
    `${Math.floor(i / COLUMNS) + 1}.${(i % COLUMNS) + 1} ${m.key} · ${m.name}\n`,
  );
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
