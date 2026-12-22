import { inflateSync, crc32 } from "node:zlib";
import { describe, expect, it } from "vitest";
import { denoiseFilm, FILM, FILM_STRIDE } from "../src/denoise.ts";
import { autoExposure, toneMap } from "../src/post.ts";
import { encodePng } from "../src/png.ts";
import { mean, random } from "./helpers.ts";

describe("png", () => {
  it("decodes to the same pixels", () => {
    const rnd = random(1);
    const [w, h] = [37, 21];
    const rgba = Uint8Array.from({ length: w * h * 4 }, (_, i) =>
      i % 4 === 3 ? 255 : Math.floor(rnd() * 256),
    );
    const png = Buffer.from(encodePng(w, h, rgba));
    expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    const data: Buffer[] = [];
    const names: string[] = [];
    let at = 8;
    while (at < png.length) {
      const size = png.readUInt32BE(at);
      const name = png.toString("latin1", at + 4, at + 8);
      names.push(name);
      expect(png.readUInt32BE(at + 8 + size)).toBe(crc32(png.subarray(at + 4, at + 8 + size)));
      if (name === "IHDR") {
        expect(png.readUInt32BE(at + 8)).toBe(w);
        expect(png.readUInt32BE(at + 12)).toBe(h);
        expect([...png.subarray(at + 16, at + 21)]).toEqual([8, 2, 0, 0, 0]);
      }
      if (name === "IDAT") data.push(png.subarray(at + 8, at + 8 + size));
      at += size + 12;
    }
    expect(names.at(-1)).toBe("IEND");
    const lines = inflateSync(Buffer.concat(data));
    const got = new Uint8Array(w * h * 3);
    const row = w * 3 + 1;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w * 3; x++) {
        const left = x >= 3 ? got[y * w * 3 + x - 3]! : 0;
        const up = y > 0 ? got[(y - 1) * w * 3 + x]! : 0;
        const corner = x >= 3 && y > 0 ? got[(y - 1) * w * 3 + x - 3]! : 0;
        const p = left + up - corner;
        const [a, b, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)];
        const paeth = a <= b && a <= c ? left : b <= c ? up : corner;
        const add = [0, left, up, (left + up) >> 1, paeth][lines[y * row]!]!;
        got[y * w * 3 + x] = lines[y * row + 1 + x]! + add;
      }
    for (let i = 0; i < w * h; i++)
      for (let k = 0; k < 3; k++) expect(got[i * 3 + k]).toBe(rgba[i * 4 + k]);
  });
});

describe("exposure and tone", () => {
  it("shows the same picture whatever the unit of the lights", () => {
    const rnd = random(2);
    const picture = Float32Array.from({ length: 3000 }, () => 0.05 + rnd());
    const weights = new Float32Array(1000).fill(1);
    const dim = picture.map((v) => v * 0.05);
    const a = toneMap(picture, autoExposure(picture, weights));
    const b = toneMap(dim, autoExposure(dim, weights));
    for (let i = 0; i < a.length; i++) expect(Math.abs(a[i]! - b[i]!)).toBeLessThanOrEqual(1);
  });

  it("is monotonic, keeps grey grey, and does not amplify darkness without limit", () => {
    let last = -1;
    for (let ev = -8; ev <= 7; ev += 0.25) {
      const v = 2 ** ev * 0.18;
      const [r, g, b] = toneMap(new Float32Array([v, v, v]), 1);
      expect(Math.max(r!, g!, b!) - Math.min(r!, g!, b!)).toBeLessThanOrEqual(2);
      expect(g).toBeGreaterThanOrEqual(last);
      last = g!;
    }
    expect(last).toBeGreaterThan(245);
    expect(Number.isFinite(autoExposure(new Float32Array(30), new Float32Array(10)))).toBe(true);
  });
});

describe("denoiser", () => {
  const [w, h] = [64, 48];
  /** A flat wall with a two-tone finish and noisy light that is brighter on the right half. */
  function film(noise: number) {
    const rnd = random(9);
    const f = new Float32Array(w * h * FILM_STRIDE);
    for (let i = 0; i < w * h; i++) {
      const x = i % w;
      const albedo = x % 8 < 4 ? 0.8 : 0.2;
      const light = x < w / 2 ? 1 : 3;
      let m2 = 0;
      const o = i * FILM_STRIDE;
      for (let s = 0; s < 16; s++) {
        const e = light * (1 + noise * (rnd() - 0.5) * 2);
        m2 += e * e;
        for (let k = 0; k < 3; k++) {
          f[o + FILM.diffuse + k]! += e * albedo;
          f[o + FILM.diffuseAlbedo + k]! += albedo;
        }
      }
      f[o + FILM.normal + 2] = 16;
      f[o + FILM.position] = x * 0.01 * 16;
      f[o + FILM.position + 1] = Math.floor(i / w) * 0.01 * 16;
      f[o + FILM.roughness] = 16;
      f[o + FILM.surface] = 16;
      f[o + FILM.count] = 16;
      f[o + FILM.diffuseMoment] = m2;
    }
    return f;
  }

  it("removes the noise and keeps the edges of light and finish", () => {
    const { linear: out } = denoiseFilm(film(1), w, h, 0.01);
    const err: number[] = [];
    const rawErr: number[] = [];
    const src = film(1);
    for (let i = 0; i < w * h; i++) {
      const x = i % w;
      const want = (x % 8 < 4 ? 0.8 : 0.2) * (x < w / 2 ? 1 : 3);
      err.push(Math.abs(out[i * 3]! / want - 1));
      rawErr.push(Math.abs(src[i * FILM_STRIDE]! / 16 / want - 1));
    }
    expect(mean(err)).toBeLessThan(mean(rawErr) / 3);
    expect(mean(err)).toBeLessThan(0.05);
  });
});
