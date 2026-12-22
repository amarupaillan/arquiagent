import { shared } from "./bvh.ts";
import { FILM, FILM_STRIDE } from "./film.ts";
import { luminance } from "./pack.ts";

export { FILM, FILM_STRIDE };

/**
 * Edge-aware à-trous filter (as in SVGF, without time). The colour of the surfaces is divided out
 * first, so only light is blurred and a tile joint stays sharp. Body and gloss go apart because a
 * reflection has its own edges. It works by rows, so several workers can share a stage.
 */
export interface DenoiseJob {
  readonly film: Float32Array;
  readonly width: number;
  readonly height: number;
  /** Size of a pixel one metre away. */
  readonly footprint: number;
  readonly eye: readonly [number, number, number];
  readonly enabled: boolean;
  /** Body rgb and variance, gloss rgb and variance; the stages go from one to the other. */
  readonly a: Float32Array;
  readonly b: Float32Array;
  /** Normal, position, roughness, plane tolerance. */
  readonly guide: Float32Array;
  readonly linear: Float32Array;
}

const PASSES = 5;
/** Prepare, the passes, put the colour back. */
export const STAGES = PASSES + 2;
const LIGHT = 8;
const GUIDE = 8;

export function denoiseJob(
  film: Float32Array,
  width: number,
  height: number,
  footprint: number,
  eye: readonly [number, number, number],
  enabled: boolean,
): DenoiseJob {
  const n = width * height;
  return {
    film,
    width,
    height,
    footprint,
    eye,
    enabled,
    a: shared.f32(n * LIGHT),
    b: shared.f32(n * LIGHT),
    guide: shared.f32(n * GUIDE),
    linear: shared.f32(n * 3),
  };
}

function prepare(job: DenoiseJob, y0: number, y1: number): void {
  const { film, width, a, guide, eye } = job;
  for (let i = y0 * width; i < y1 * width; i++) {
    const p = i * FILM_STRIDE;
    const l = i * LIGHT;
    const g = i * GUIDE;
    const n = film[p + FILM.surface]!;
    if (n === 0) {
      a[l + 3] = a[l + 7] = -1;
      continue;
    }
    for (let part = 0; part < 2; part++) {
      const from = p + part * 3;
      const colour = p + FILM.diffuseAlbedo + part * 3;
      const to = l + part * 4;
      const strength = luminance(film[colour]!, film[colour + 1]!, film[colour + 2]!) / n;
      if (strength < 1e-3) {
        // Nothing here to blur, and nothing to give to the neighbours.
        a[to] = a[to + 1] = a[to + 2] = 0;
        a[to + 3] = -1;
        continue;
      }
      for (let k = 0; k < 3; k++)
        a[to + k] = film[from + k]! / Math.max(film[colour + k]!, 1e-4 * n);
      const mean = luminance(a[to]!, a[to + 1]!, a[to + 2]!);
      const spread = film[p + FILM.diffuseMoment + part]! / n - mean * mean;
      a[to + 3] = n < 4 ? mean * mean : Math.max(0, spread) / (n - 1);
    }
    const nx = film[p + FILM.normal]!;
    const ny = film[p + FILM.normal + 1]!;
    const nz = film[p + FILM.normal + 2]!;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    guide[g] = nx / len;
    guide[g + 1] = ny / len;
    guide[g + 2] = nz / len;
    const x = (guide[g + 3] = film[p + FILM.position]! / n);
    const y = (guide[g + 4] = film[p + FILM.position + 1]! / n);
    const z = (guide[g + 5] = film[p + FILM.position + 2]! / n);
    guide[g + 6] = film[p + FILM.roughness]! / n;
    const d = Math.hypot(x - eye[0], y - eye[1], z - eye[2]);
    guide[g + 7] = 1 / (2 * job.footprint * d + 1e-4);
  }
}

/** Total weight under which a pixel found nobody like it (a full neighbourhood adds 1). */
const LONELY = 0.3;
/** After a pass, neighbours share samples: what noise is left is more than if they did not. */
const KIN = 2;
const KERNEL = [3 / 8, 1 / 4, 1 / 16] as const;

function blur(job: DenoiseJob, pass: number, y0: number, y1: number): void {
  const { width, height, guide } = job;
  const src = pass % 2 === 0 ? job.a : job.b;
  const dst = pass % 2 === 0 ? job.b : job.a;
  const step = 1 << pass;

  /** Variance around a pixel, smoothed: a single one is too noisy to trust. */
  const around = (x: number, y: number, o: number): number => {
    let sum = 0;
    let total = 0;
    for (let j = -1; j <= 1; j++) {
      const yy = y + j;
      if (yy < 0 || yy >= height) continue;
      for (let i = -1; i <= 1; i++) {
        const xx = x + i;
        if (xx < 0 || xx >= width) continue;
        const v = src[(yy * width + xx) * LIGHT + o]!;
        if (v < 0) continue;
        const w = (i === 0 ? 2 : 1) * (j === 0 ? 2 : 1);
        sum += v * w;
        total += w;
      }
    }
    return sum / total;
  };

  for (let y = y0; y < y1; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const c = i * LIGHT;
      const g = i * GUIDE;
      const hasBody = src[c + 3]! >= 0;
      const hasGloss = src[c + 7]! >= 0;
      for (let k = 0; k < LIGHT; k++) dst[c + k] = src[c + k]!;
      if (!hasBody && !hasGloss) continue;
      const nx = guide[g]!;
      const ny = guide[g + 1]!;
      const nz = guide[g + 2]!;
      const px = guide[g + 3]!;
      const py = guide[g + 4]!;
      const pz = guide[g + 5]!;
      const rough = guide[g + 6]!;
      const plane = guide[g + 7]!;
      const lb = luminance(src[c]!, src[c + 1]!, src[c + 2]!);
      const lg = luminance(src[c + 4]!, src[c + 5]!, src[c + 6]!);
      const sb = hasBody ? 1 / (6 * Math.sqrt(around(x, y, 3)) + 0.004 * lb + 1e-7) : 0;
      // A clear reflection is a picture: respect smaller differences.
      const sg = hasGloss
        ? 1 / ((2 + 6 * Math.min(1, rough * 2)) * Math.sqrt(around(x, y, 7)) + 0.004 * lg + 1e-7)
        : 0;
      const w0 = KERNEL[0] * KERNEL[0];
      let bw = hasBody ? w0 : 0;
      let b0 = src[c]! * bw;
      let b1 = src[c + 1]! * bw;
      let b2 = src[c + 2]! * bw;
      let bv = src[c + 3]! * bw * bw;
      let gw = hasGloss ? w0 : 0;
      let g0 = src[c + 4]! * gw;
      let g1 = src[c + 5]! * gw;
      let g2 = src[c + 6]! * gw;
      let gv = src[c + 7]! * gw * gw;
      for (let j = -2; j <= 2; j++) {
        const yy = y + j * step;
        if (yy < 0 || yy >= height) continue;
        const kj = KERNEL[j < 0 ? -j : j]!;
        for (let k = -2; k <= 2; k++) {
          const xx = x + k * step;
          if (xx < 0 || xx >= width || (j === 0 && k === 0)) continue;
          const q = yy * width + xx;
          const s = q * LIGHT;
          const useBody = hasBody && src[s + 3]! >= 0;
          const useGloss = hasGloss && src[s + 7]! >= 0;
          if (!useBody && !useGloss) continue;
          const h = q * GUIDE;
          const dot = nx * guide[h]! + ny * guide[h + 1]! + nz * guide[h + 2]!;
          if (dot < 0.9) continue;
          const away =
            nx * (guide[h + 3]! - px) + ny * (guide[h + 4]! - py) + nz * (guide[h + 5]! - pz);
          const edge = (1 - dot) * 90 + (away < 0 ? -away : away) * plane;
          if (edge > 8) continue;
          const kernel = KERNEL[k < 0 ? -k : k]! * kj;
          if (useBody) {
            const r = src[s]!;
            const gr = src[s + 1]!;
            const bl = src[s + 2]!;
            const diff = lb - luminance(r, gr, bl);
            const w = kernel * Math.exp(-edge - (diff < 0 ? -diff : diff) * sb);
            bw += w;
            b0 += r * w;
            b1 += gr * w;
            b2 += bl * w;
            bv += src[s + 3]! * w * w;
          }
          if (useGloss) {
            const r = src[s + 4]!;
            const gr = src[s + 5]!;
            const bl = src[s + 6]!;
            const diff = lg - luminance(r, gr, bl);
            const w =
              kernel *
              Math.exp(
                -edge - (diff < 0 ? -diff : diff) * sg - Math.abs(guide[h + 6]! - rough) * 12,
              );
            gw += w;
            g0 += r * w;
            g1 += gr * w;
            g2 += bl * w;
            gv += src[s + 7]! * w * w;
          }
        }
      }
      // A pixel on an edge is half one surface and half another: no neighbour looks like it, and
      // it would stay as a noisy dot. There, only the light has to be alike.
      if (pass < 2 && ((hasBody && bw < LONELY) || (hasGloss && gw < LONELY)))
        for (let j = -1; j <= 1; j++)
          for (let k = -1; k <= 1; k++) {
            const xx = x + k;
            const yy = y + j;
            if (xx < 0 || xx >= width || yy < 0 || yy >= height || (j === 0 && k === 0)) continue;
            const s = (yy * width + xx) * LIGHT;
            for (let part = 0; part < 8; part += 4) {
              const body = part === 0;
              if (src[c + part + 3]! < 0 || src[s + part + 3]! < 0) continue;
              if ((body ? bw : gw) >= LONELY + 0.5) continue;
              const r = src[s + part]!;
              const gr = src[s + part + 1]!;
              const bl = src[s + part + 2]!;
              const diff = Math.abs((body ? lb : lg) - luminance(r, gr, bl));
              const w = 0.1 * Math.exp(-diff * (body ? sb : sg));
              if (body) {
                bw += w;
                b0 += r * w;
                b1 += gr * w;
                b2 += bl * w;
                bv += src[s + 3]! * w * w;
              } else {
                gw += w;
                g0 += r * w;
                g1 += gr * w;
                g2 += bl * w;
                gv += src[s + 7]! * w * w;
              }
            }
          }
      if (hasBody) {
        dst[c] = b0 / bw;
        dst[c + 1] = b1 / bw;
        dst[c + 2] = b2 / bw;
        dst[c + 3] = Math.min(src[c + 3]!, (KIN * bv) / (bw * bw));
      }
      if (hasGloss) {
        dst[c + 4] = g0 / gw;
        dst[c + 5] = g1 / gw;
        dst[c + 6] = g2 / gw;
        dst[c + 7] = Math.min(src[c + 7]!, (KIN * gv) / (gw * gw));
      }
    }
}

function resolve(job: DenoiseJob, y0: number, y1: number): void {
  const { film, width, linear, enabled } = job;
  const light = PASSES % 2 === 0 ? job.a : job.b;
  for (let i = y0 * width; i < y1 * width; i++) {
    const p = i * FILM_STRIDE;
    const l = i * LIGHT;
    const n = film[p + FILM.count]! || 1;
    for (let k = 0; k < 3; k++) {
      let v = film[p + FILM.direct + k]!;
      v +=
        enabled && light[l + 3]! >= 0
          ? light[l + k]! * film[p + FILM.diffuseAlbedo + k]!
          : film[p + FILM.diffuse + k]!;
      v +=
        enabled && light[l + 7]! >= 0
          ? light[l + 4 + k]! * film[p + FILM.glossAlbedo + k]!
          : film[p + FILM.gloss + k]!;
      linear[i * 3 + k] = v / n;
    }
  }
}

export function denoiseStage(job: DenoiseJob, stage: number, y0: number, y1: number): void {
  if (stage === STAGES - 1) resolve(job, y0, y1);
  else if (!job.enabled) return;
  else if (stage === 0) prepare(job, y0, y1);
  else blur(job, stage - 1, y0, y1);
}

/** The whole filter in this thread. */
export function denoiseFilm(
  film: Float32Array,
  width: number,
  height: number,
  footprint: number,
): DenoiseJob {
  const job = denoiseJob(film, width, height, footprint, [0, 0, 1], true);
  for (let stage = 0; stage < STAGES; stage++) denoiseStage(job, stage, 0, height);
  return job;
}
