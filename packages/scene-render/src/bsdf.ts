import { shared } from "./bvh.ts";

/**
 * One material model: matte body plus a GGX gloss. Metals have only the gloss, in their colour.
 * Light the gloss loses between microfacets is given back, and the body gets only what the gloss
 * did not reflect, so white stays white and nothing gives back more than it gets.
 */
const SIZE = 32;
const MIN_ROUGHNESS = 0.04;
/** From here on a non-metal is plain matte: the 4 % of gloss would only be noise. */
export const MATTE = 0.95;

/** Gloss of a white surface by angle and roughness, split so any colour can be rebuilt. */
export function glossTable(): Float32Array {
  const table = shared.f32(SIZE * SIZE * 2);
  const steps = 16;
  for (let r = 0; r < SIZE; r++) {
    const rough = Math.max(MIN_ROUGHNESS, r / (SIZE - 1));
    const a2 = rough ** 4;
    for (let c = 0; c < SIZE; c++) {
      const nv = Math.max(1e-3, c / (SIZE - 1));
      const h = new Float64Array(3);
      let scale = 0;
      let bias = 0;
      for (let i = 0; i < steps * steps; i++) {
        visibleNormal(
          Math.sqrt(1 - nv * nv), 0, nv, rough * rough,
          ((i % steps) + 0.5) / steps, (Math.floor(i / steps) + 0.5) / steps, h,
        ); // prettier-ignore
        const vh = Math.sqrt(1 - nv * nv) * h[0]! + nv * h[2]!;
        const nl = 2 * vh * h[2]! - nv;
        if (nl <= 0 || vh <= 0) continue;
        const lv = Math.sqrt(a2 + (1 - a2) * nv * nv);
        const ll = Math.sqrt(a2 + (1 - a2) * nl * nl);
        // weight = G2 / G1 for a sampled visible normal
        const w = (nl * (nv + lv)) / (nl * lv + nv * ll);
        const f = (1 - vh) ** 5;
        scale += w * (1 - f);
        bias += w * f;
      }
      table[(r * SIZE + c) * 2] = scale / (steps * steps);
      table[(r * SIZE + c) * 2 + 1] = bias / (steps * steps);
    }
  }
  return table;
}

/** Microfacet normal seen from `v` (z is up), by the spherical cap method (Dupuy, Benyoub 2023). */
function visibleNormal(
  vx: number,
  vy: number,
  vz: number,
  alpha: number,
  u1: number,
  u2: number,
  out: Float64Array,
): void {
  let x = vx * alpha;
  let y = vy * alpha;
  let z = vz;
  const l = 1 / Math.sqrt(x * x + y * y + z * z);
  x *= l;
  y *= l;
  z *= l;
  const phi = 2 * Math.PI * u1;
  const cz = (1 - u2) * (1 + z) - z;
  const sin = Math.sqrt(Math.max(0, 1 - cz * cz));
  const hx = (sin * Math.cos(phi) + x) * alpha;
  const hy = (sin * Math.sin(phi) + y) * alpha;
  const hz = Math.max(1e-9, cz + z);
  const m = 1 / Math.sqrt(hx * hx + hy * hy + hz * hz);
  out[0] = hx * m;
  out[1] = hy * m;
  out[2] = hz * m;
}

export interface Bsdf {
  /** Body rgb, gloss rgb (both already times the cosine), density, direction of the light. */
  readonly out: Float64Array;
  /** Colour of the body, then of the gloss: what the denoiser takes out before it blurs. */
  readonly albedo: Float64Array;
  /** `n` and `o` (towards the viewer) are unit vectors on the same side. Colour is linear. */
  readonly setup: (
    nx: number,
    ny: number,
    nz: number,
    ox: number,
    oy: number,
    oz: number,
    r: number,
    g: number,
    b: number,
    metalness: number,
    roughness: number,
  ) => void;
  /** Fills `out` for a light direction. False if it is behind. */
  readonly evaluate: (lx: number, ly: number, lz: number) => boolean;
  /** Chooses a direction and fills `out`. False if the path ends here. */
  readonly sample: (u0: number, u1: number, u2: number) => boolean;
}

export function createBsdf(table: Float32Array = glossTable()): Bsdf {
  const out = new Float64Array(10);
  const albedo = new Float64Array(6);
  // normal 0-2, viewer 3-5, tangents 6-11, f0 12-14, body/pi 15-17, gain 18-20,
  // a2 21, n.o 22, chance of gloss 23, alpha 24
  const s = new Float64Array(25);
  const h = new Float64Array(3);

  const setup: Bsdf["setup"] = (nx, ny, nz, ox, oy, oz, r, g, b, metalness, roughness) => {
    s[0] = nx;
    s[1] = ny;
    s[2] = nz;
    s[3] = ox;
    s[4] = oy;
    s[5] = oz;
    const sign = nz >= 0 ? 1 : -1;
    const k = -1 / (sign + nz);
    const m = nx * ny * k;
    s[6] = 1 + sign * nx * nx * k;
    s[7] = sign * m;
    s[8] = -sign * nx;
    s[9] = m;
    s[10] = sign + ny * ny * k;
    s[11] = -ny;
    const nv = Math.min(1, Math.max(1e-4, nx * ox + ny * oy + nz * oz));
    s[22] = nv;
    const body = 1 - metalness;
    if (metalness === 0 && roughness >= MATTE) {
      s[23] = 0;
      albedo[0] = r;
      albedo[1] = g;
      albedo[2] = b;
      albedo[3] = albedo[4] = albedo[5] = 0;
      s[15] = r / Math.PI;
      s[16] = g / Math.PI;
      s[17] = b / Math.PI;
      return;
    }
    const rough = Math.min(1, Math.max(MIN_ROUGHNESS, roughness));
    const alpha = rough * rough;
    s[24] = alpha;
    s[21] = alpha * alpha;
    const fx = nv * (SIZE - 1);
    const fy = rough * (SIZE - 1);
    const x = Math.min(SIZE - 2, Math.floor(fx));
    const y = Math.min(SIZE - 2, Math.floor(fy));
    const wx = fx - x;
    const wy = fy - y;
    const at = (y * SIZE + x) * 2;
    const w00 = (1 - wx) * (1 - wy);
    const w10 = wx * (1 - wy);
    const w01 = (1 - wx) * wy;
    const w11 = wx * wy;
    const up = at + SIZE * 2;
    const scale = table[at]! * w00 + table[at + 2]! * w10 + table[up]! * w01 + table[up + 2]! * w11;
    const bias =
      table[at + 1]! * w00 + table[at + 3]! * w10 + table[up + 1]! * w01 + table[up + 3]! * w11;
    const lost = 1 / (scale + bias) - 1;
    const f0 = 0.04 * body;
    const f0r = f0 + r * metalness;
    const f0g = f0 + g * metalness;
    const f0b = f0 + b * metalness;
    s[12] = f0r;
    s[13] = f0g;
    s[14] = f0b;
    // What a non-metal and a metal of this colour would return, mixed; the gain gets there.
    const plain = (0.04 * scale + bias) * (1 + 0.04 * lost);
    const gr = body * plain + metalness * (r * scale + bias) * (1 + r * lost);
    const gg = body * plain + metalness * (g * scale + bias) * (1 + g * lost);
    const gb = body * plain + metalness * (b * scale + bias) * (1 + b * lost);
    s[18] = gr / (f0r * scale + bias);
    s[19] = gg / (f0g * scale + bias);
    s[20] = gb / (f0b * scale + bias);
    const left = body * (1 - plain);
    albedo[0] = r * left;
    albedo[1] = g * left;
    albedo[2] = b * left;
    albedo[3] = gr;
    albedo[4] = gg;
    albedo[5] = gb;
    s[15] = albedo[0]! / Math.PI;
    s[16] = albedo[1]! / Math.PI;
    s[17] = albedo[2]! / Math.PI;
    const gloss = gr + gg + gb;
    const matte = albedo[0]! + albedo[1]! + albedo[2]!;
    // At least a quarter each, so neither is starved when both are there.
    s[23] = matte < 1e-4 ? 1 : Math.min(0.75, Math.max(0.25, gloss / (gloss + matte)));
  };

  const evaluate: Bsdf["evaluate"] = (lx, ly, lz) => {
    const nl = s[0]! * lx + s[1]! * ly + s[2]! * lz;
    if (nl <= 0) return false;
    const chance = s[23]!;
    out[0] = s[15]! * nl;
    out[1] = s[16]! * nl;
    out[2] = s[17]! * nl;
    let pdf = ((1 - chance) * nl) / Math.PI;
    if (chance > 0) {
      let hx = lx + s[3]!;
      let hy = ly + s[4]!;
      let hz = lz + s[5]!;
      const l = 1 / Math.sqrt(hx * hx + hy * hy + hz * hz);
      hx *= l;
      hy *= l;
      hz *= l;
      const nh = s[0]! * hx + s[1]! * hy + s[2]! * hz;
      const vh = s[3]! * hx + s[4]! * hy + s[5]! * hz;
      const nv = s[22]!;
      const a2 = s[21]!;
      const q = nh * nh * (a2 - 1) + 1;
      const d = a2 / (Math.PI * q * q);
      const lv = Math.sqrt(a2 + (1 - a2) * nv * nv);
      const ll = Math.sqrt(a2 + (1 - a2) * nl * nl);
      const c = (0.5 * d * nl) / (nl * lv + nv * ll);
      const m = 1 - Math.min(1, Math.max(0, vh));
      const f = m * m * m * m * m;
      out[3] = (s[12]! + (1 - s[12]!) * f) * c * s[18]!;
      out[4] = (s[13]! + (1 - s[13]!) * f) * c * s[19]!;
      out[5] = (s[14]! + (1 - s[14]!) * f) * c * s[20]!;
      pdf += (chance * d) / (2 * (nv + lv));
    } else out[3] = out[4] = out[5] = 0;
    out[6] = pdf;
    out[7] = lx;
    out[8] = ly;
    out[9] = lz;
    return pdf > 0;
  };

  const sample: Bsdf["sample"] = (u0, u1, u2) => {
    let x: number;
    let y: number;
    let z: number;
    if (u0 < s[23]!) {
      const vx = s[3]! * s[6]! + s[4]! * s[7]! + s[5]! * s[8]!;
      const vy = s[3]! * s[9]! + s[4]! * s[10]! + s[5]! * s[11]!;
      const vz = s[22]!;
      visibleNormal(vx, vy, vz, s[24]!, u1, u2, h);
      const d = 2 * (vx * h[0]! + vy * h[1]! + vz * h[2]!);
      x = d * h[0]! - vx;
      y = d * h[1]! - vy;
      z = d * h[2]! - vz;
    } else {
      const r = Math.sqrt(u1);
      const phi = 2 * Math.PI * u2;
      x = r * Math.cos(phi);
      y = r * Math.sin(phi);
      z = Math.sqrt(1 - u1);
    }
    if (z <= 1e-6) return false;
    return evaluate(
      x * s[6]! + y * s[9]! + z * s[0]!,
      x * s[7]! + y * s[10]! + z * s[1]!,
      x * s[8]! + y * s[11]! + z * s[2]!,
    );
  };

  return { out, albedo, setup, evaluate, sample };
}
