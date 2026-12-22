import { luminance } from "./pack.ts";

/** Where the average of the room lands. Kitchens are white: grey-card 0.18 would look dim. */
const KEY = 0.45;
/** Out of these limits a scene is really dark (or burnt), and pushing it would only show noise. */
const LIMITS = [1 / 256, 256] as const;

/**
 * Exposure from the logarithmic average of the surfaces, without the darkest and brightest 5 %.
 * `surface` is how much of each pixel is a surface; lamps and sky do not count.
 */
export function autoExposure(linear: Float32Array, surface: Float32Array): number {
  const logs = new Float32Array(surface.length);
  let n = 0;
  for (let i = 0; i < surface.length; i++)
    if (surface[i]! > 0.5)
      logs[n++] = Math.log(
        luminance(linear[i * 3]!, linear[i * 3 + 1]!, linear[i * 3 + 2]!) + 1e-6,
      );
  if (n === 0) return 1;
  const used = logs.subarray(0, n).sort();
  const cut = Math.floor(n * 0.05);
  let sum = 0;
  for (let i = cut; i < n - cut; i++) sum += used[i]!;
  const average = Math.exp(sum / (n - 2 * cut));
  return Math.min(LIMITS[1], Math.max(LIMITS[0], KEY / average));
}

const MIN_EV = -12.47393;
const MAX_EV = 4.026069;
const curve = (x: number): number => {
  const x2 = x * x;
  const x4 = x2 * x2;
  return (
    15.5 * x4 * x2 -
    40.14 * x4 * x +
    31.96 * x4 -
    6.868 * x2 * x +
    0.4298 * x2 +
    0.1191 * x -
    0.00232
  );
};
/** AgX is flat on purpose; this much contrast and colour is put back. */
const CONTRAST = 1.32;
const SATURATION = 1.18;

/** Film-like response (AgX, Troy Sobotka; fit by Benjamin Wrensch): highlights fade to white. */
export function toneMap(linear: Float32Array, exposure: number): Uint8Array {
  const n = linear.length / 3;
  const rgba = new Uint8Array(n * 4);
  const film = (v: number): number => {
    const ev = (Math.log2(Math.max(v, 1e-10)) - MIN_EV) / (MAX_EV - MIN_EV);
    return Math.max(0, curve(Math.min(1, Math.max(0, ev)))) ** CONTRAST;
  };
  for (let i = 0; i < n; i++) {
    const r = linear[i * 3]! * exposure;
    const g = linear[i * 3 + 1]! * exposure;
    const b = linear[i * 3 + 2]! * exposure;
    let x = film(0.842479062253094 * r + 0.0784335999999992 * g + 0.0792237451477643 * b);
    let y = film(0.0423282422610123 * r + 0.878468636469772 * g + 0.0791661274605434 * b);
    let z = film(0.0423756549057051 * r + 0.0784336 * g + 0.879142973793104 * b);
    const grey = luminance(x, y, z);
    x = grey + (x - grey) * SATURATION;
    y = grey + (y - grey) * SATURATION;
    z = grey + (z - grey) * SATURATION;
    // Half a step up or down, always the same for a pixel, hides bands on smooth walls.
    const dither = (Math.imul(i + 1, 0x9e3779b1) >>> 0) / 4294967296 - 0.5;
    const put = (k: number, v: number): void => {
      rgba[i * 4 + k] = Math.min(255, Math.max(0, Math.round(v * 255 + dither)));
    };
    put(0, 1.19687900512017 * x - 0.0980208811401368 * y - 0.0990297440797205 * z);
    put(1, -0.0528968517574562 * x + 1.15190312990417 * y - 0.0989611768448433 * z);
    put(2, -0.0529716355144438 * x - 0.0980434501171241 * y + 1.15107367264116 * z);
    rgba[i * 4 + 3] = 255;
  }
  return rgba;
}
