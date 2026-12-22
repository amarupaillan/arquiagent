import { crc32, deflateSync } from "node:zlib";

/** RGB, 8 bits. Alpha is dropped: a photo has none. */
export function encodePng(width: number, height: number, rgba: Uint8Array): Uint8Array {
  if (rgba.length !== width * height * 4) throw new RangeError("png: size does not match pixels");
  const row = width * 3;
  const lines = Buffer.alloc((row + 1) * height);
  for (let y = 0; y < height; y++) {
    const o = y * (row + 1);
    lines[o] = 4; // Paeth: the best single choice for photos
    for (let x = 0; x < width; x++)
      for (let k = 0; k < 3; k++) {
        const p = (y * width + x) * 4 + k;
        const left = x > 0 ? rgba[p - 4]! : 0;
        const up = y > 0 ? rgba[p - width * 4]! : 0;
        const corner = x > 0 && y > 0 ? rgba[p - width * 4 - 4]! : 0;
        const a = Math.abs(up - corner);
        const b = Math.abs(left - corner);
        const c = Math.abs(left + up - 2 * corner);
        lines[o + 1 + x * 3 + k] = rgba[p]! - (a <= b && a <= c ? left : b <= c ? up : corner);
      }
  }
  const chunk = (name: string, data: Uint8Array): Buffer => {
    const out = Buffer.alloc(data.length + 12);
    out.writeUInt32BE(data.length, 0);
    out.write(name, 4, "latin1");
    out.set(data, 8);
    out.writeUInt32BE(crc32(out.subarray(4, data.length + 8)), data.length + 8);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = 8;
  head[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", head),
    chunk("sRGB", Buffer.from([0])),
    chunk("IDAT", deflateSync(lines, { level: 6 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
