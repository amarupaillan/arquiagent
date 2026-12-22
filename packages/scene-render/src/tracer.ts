import { createBsdf } from "./bsdf.ts";
import { createIntersector } from "./bvh.ts";
import { FILM, FILM_STRIDE } from "./film.ts";
import { EMITTER, luminance, MATERIAL, toLinear } from "./pack.ts";
import type { Packed } from "./pack.ts";
import { createSampler } from "./sampler.ts";

export interface TraceSettings {
  readonly width: number;
  readonly height: number;
  /** Planned samples per pixel. */
  readonly spp: number;
  readonly seed: number;
  readonly maxBounces: number;
  /** Most light one indirect sample may carry; Infinity is unbiased. */
  readonly clamp: number;
}

export interface Tracer {
  /** Adds samples `s0` to `s1` of a rectangle of pixels to the film. */
  readonly render: (
    film: Float32Array,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    s0: number,
    s1: number,
  ) => void;
  readonly rays: () => number;
}

/** With this many emitters or fewer, the first surface asks all of them. */
const ASK_ALL = 6;
/** Part of the clamp under which light is not worth a ray every time. */
const FAINT = 0.025;
const MAX_SHEETS = 12;
/** Random pairs per bounce. */
const PAIRS = 16;

/** Light a thin sheet of glass reflects, both faces together. */
const sheet = (cos: number): number => {
  const m = 1 - Math.min(1, cos);
  const f = 0.04 + 0.96 * m * m * m * m * m;
  return (2 * f) / (1 + f);
};

export function createTracer(scene: Packed, settings: TraceSettings): Tracer {
  const { material, normals, uvs, materials, materialCount, textures, emitters, sky, sun } = scene;
  const { lightCount, portalCount, hasSky, epsilon, camera } = scene;
  const { width, height, clamp, maxBounces } = settings;
  const emitterCount = lightCount + portalCount;
  const sampler = createSampler(settings.seed, settings.spp);
  const u = sampler.out;
  const bsdf = createBsdf(scene.gloss);
  const f = bsdf.out;
  const { tris } = scene.bvh;
  const ix = createIntersector(scene.bvh, (tri, dx, dy, dz) => {
    const m = material[tri]!;
    if (m >= materialCount) return 0;
    const opacity = materials[m * MATERIAL + 5]!;
    if (opacity >= 1) return 0;
    const n = tri * 3;
    const cos = Math.abs(dx * normals[n]! + dy * normals[n + 1]! + dz * normals[n + 2]!);
    return (1 - sheet(cos)) * (1 - opacity);
  });
  const { hit } = ix;
  let rays = 0;
  const faint = clamp < Infinity ? clamp * FAINT : 0;

  const linear = new Float64Array(256);
  for (let i = 0; i < 256; i++) linear[i] = toLinear(i / 255);

  /** Colour, roughness and tangent normal of the texture under a point. */
  const tex = new Float64Array(7);
  const fetch = (index: number, uu: number, vv: number): void => {
    const t = textures[index]!;
    const w = t.width;
    const h = t.height;
    const x = (uu - Math.floor(uu)) * w - 0.5;
    const y = (vv - Math.floor(vv)) * h - 0.5;
    const xf = Math.floor(x);
    const yf = Math.floor(y);
    const fx = x - xf;
    const fy = y - yf;
    const xa = xf < 0 ? w - 1 : xf;
    const ya = yf < 0 ? h - 1 : yf;
    const xb = xa + 1 >= w ? 0 : xa + 1;
    const yb = ya + 1 >= h ? 0 : ya + 1;
    const p0 = ya * w + xa;
    const p1 = ya * w + xb;
    const p2 = yb * w + xa;
    const p3 = yb * w + xb;
    const w0 = (1 - fx) * (1 - fy);
    const w1 = fx * (1 - fy);
    const w2 = (1 - fx) * fy;
    const w3 = fx * fy;
    const c = t.rgba;
    for (let k = 0; k < 3; k++)
      tex[k] =
        linear[c[p0 * 4 + k]!]! * w0 +
        linear[c[p1 * 4 + k]!]! * w1 +
        linear[c[p2 * 4 + k]!]! * w2 +
        linear[c[p3 * 4 + k]!]! * w3;
    const rs = t.roughnessStep;
    const r = t.roughness;
    tex[3] =
      rs === 0
        ? 1
        : (r[p0 * rs]! * w0 + r[p1 * rs]! * w1 + r[p2 * rs]! * w2 + r[p3 * rs]! * w3) / 255;
    const ns = t.normalStep;
    if (ns === 0) return;
    const n = t.normal;
    for (let k = 0; k < 3; k++)
      tex[4 + k] =
        (n[p0 * ns + k]! * w0 +
          n[p1 * ns + k]! * w1 +
          n[p2 * ns + k]! * w2 +
          n[p3 * ns + k]! * w3) /
          127.5 -
        1;
  };

  /** Tilts the normal `ns` by the texture. Tangents come from how the uv lies on the triangle. */
  const ns = new Float64Array(3);
  const tilt = (tri: number): void => {
    const a = tri * 6;
    const b = tri * 9;
    const u1 = uvs[a + 2]! - uvs[a]!;
    const v1 = uvs[a + 3]! - uvs[a + 1]!;
    const u2 = uvs[a + 4]! - uvs[a]!;
    const v2 = uvs[a + 5]! - uvs[a + 1]!;
    const det = u1 * v2 - u2 * v1;
    if (det === 0) return;
    const s = 1 / det;
    let tx = (tris[b + 3]! * v2 - tris[b + 6]! * v1) * s;
    let ty = (tris[b + 4]! * v2 - tris[b + 7]! * v1) * s;
    let tz = (tris[b + 5]! * v2 - tris[b + 8]! * v1) * s;
    // Texture rows go down, green goes up.
    let bx = (tris[b + 3]! * u2 - tris[b + 6]! * u1) * s;
    let by = (tris[b + 4]! * u2 - tris[b + 7]! * u1) * s;
    let bz = (tris[b + 5]! * u2 - tris[b + 8]! * u1) * s;
    const lt = tex[4]! / (Math.sqrt(tx * tx + ty * ty + tz * tz) || 1);
    const lb = tex[5]! / (Math.sqrt(bx * bx + by * by + bz * bz) || 1);
    tx *= lt;
    ty *= lt;
    tz *= lt;
    bx *= lb;
    by *= lb;
    bz *= lb;
    const x = tx + bx + ns[0]! * tex[6]!;
    const y = ty + by + ns[1]! * tex[6]!;
    const z = tz + bz + ns[2]! * tex[6]!;
    const l = Math.sqrt(x * x + y * y + z * z);
    if (!(l > 1e-6)) return;
    ns[0] = x / l;
    ns[1] = y / l;
    ns[2] = z / l;
  };

  const air = new Float64Array(3);
  const skyAt = (dy: number): void => {
    if (dy >= 0) {
      const t = Math.sqrt(dy);
      for (let k = 0; k < 3; k++) air[k] = sky[3 + k]! * (1 - t) + sky[k]! * t;
    } else for (let k = 0; k < 3; k++) air[k] = sky[6 + k]!;
  };

  /** How much an emitter is worth asking from a point: strength, angle and distance. */
  const worth = (i: number, x: number, y: number, z: number): number => {
    const e = i * EMITTER;
    const dx = x - emitters[e]!;
    const dy = y - emitters[e + 1]!;
    const dz = z - emitters[e + 2]!;
    let side = dx * emitters[e + 9]! + dy * emitters[e + 10]! + dz * emitters[e + 11]!;
    if (i >= lightCount) side = Math.abs(side);
    if (side <= 0) return 0;
    const d2 = dx * dx + dy * dy + dz * dz;
    return (emitters[e + 13]! * (0.1 + side / Math.sqrt(d2))) / (d2 + emitters[e + 12]!);
  };
  const chance = (i: number, x: number, y: number, z: number, all: boolean): number => {
    if (all) return 1;
    let sum = 0;
    for (let k = 0; k < emitterCount; k++) sum += worth(k, x, y, z);
    return sum > 0 ? worth(i, x, y, z) / sum : 0;
  };

  /** Density with which the portals would have chosen this direction. */
  const portalDensity = (
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    all: boolean,
  ): number => {
    let sum = 0;
    for (let i = lightCount; i < emitterCount; i++) {
      const e = i * EMITTER;
      const nx = emitters[e + 9]!;
      const ny = emitters[e + 10]!;
      const nz = emitters[e + 11]!;
      const cos = dx * nx + dy * ny + dz * nz;
      if (cos === 0) continue;
      const cx = emitters[e]! - x;
      const cy = emitters[e + 1]! - y;
      const cz = emitters[e + 2]! - z;
      const t = (cx * nx + cy * ny + cz * nz) / cos;
      if (t <= 0) continue;
      const px = dx * t - cx;
      const py = dy * t - cy;
      const pz = dz * t - cz;
      // Coordinates in the parallelogram: p = a u + b v.
      const ux = emitters[e + 3]!;
      const uy = emitters[e + 4]!;
      const uz = emitters[e + 5]!;
      const vx = emitters[e + 6]!;
      const vy = emitters[e + 7]!;
      const vz = emitters[e + 8]!;
      const area = emitters[e + 12]!;
      const a =
        ((py * vz - pz * vy) * nx + (pz * vx - px * vz) * ny + (px * vy - py * vx) * nz) / area;
      const b =
        ((uy * pz - uz * py) * nx + (uz * px - ux * pz) * ny + (ux * py - uy * px) * nz) / area;
      if (Math.abs(a) > 0.5 || Math.abs(b) > 0.5) continue;
      sum += (chance(i, x, y, z, all) * t * t) / (Math.abs(cos) * area);
    }
    return sum;
  };

  // Camera frame.
  const [cx, cy, cz] = camera.position;
  let fx = camera.target[0] - cx;
  let fy = camera.target[1] - cy;
  let fz = camera.target[2] - cz;
  let l = Math.hypot(fx, fy, fz);
  fx /= l;
  fy /= l;
  fz /= l;
  // Looking straight up or down, "up" is away from the viewer.
  const steep = Math.abs(fy) > 0.9999;
  let rx = steep ? 1 : -fz;
  const ry = 0;
  let rz = steep ? 0 : fx;
  l = Math.hypot(rx, rz);
  rx /= l;
  rz /= l;
  const ux = ry * fz - rz * fy;
  const uy = rz * fx - rx * fz;
  const uz = rx * fy - ry * fx;
  const half = Math.tan((camera.fov_deg * Math.PI) / 360);

  /** Light of the current path after its first surface. */
  const rest = new Float64Array(3);
  /** Part of `rest` that belongs to the body of the first surface. */
  const share = new Float64Array(3);
  /** Light the first surface got straight from lamps, sun and windows: body, gloss. */
  const first = new Float64Array(6);

  const tent = (v: number): number => (v < 0.5 ? Math.sqrt(2 * v) - 1 : 1 - Math.sqrt(2 - 2 * v));

  const path = (film: Float32Array, px: number, py: number, sample: number): void => {
    const at = (py * width + px) * FILM_STRIDE;
    sampler.start(py * width + px, sample);
    sampler.pair(0);
    const sx = ((px + 0.5 + tent(u[0]!) * 0.85) / width) * 2 - 1;
    const sy = 1 - ((py + 0.5 + tent(u[1]!) * 0.85) / height) * 2;
    const kx = (sx * half * width) / height;
    const ky = sy * half;
    let dx = fx + rx * kx + ux * ky;
    let dy = fy + ry * kx + uy * ky;
    let dz = fz + rz * kx + uz * ky;
    let n = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);
    dx *= n;
    dy *= n;
    dz *= n;
    let ox = cx;
    let oy = cy;
    let oz = cz;
    let tr = 1;
    let tg = 1;
    let tb = 1;
    // Last place where the path changed direction, for weighing lamps found by chance.
    let lx = ox;
    let ly = oy;
    let lz = oz;
    let density = 0;
    let askedAll = false;
    let travelled = 0;
    let depth = 0;
    let sheets = 0;
    let surface = false;
    let soft = false;
    let da = 1;
    let ga = 1;
    rest.fill(0);
    share.fill(0);
    first.fill(0);
    film[at + FILM.count]! += 1;

    for (;;) {
      rays++;
      const tri = ix.closest(ox, oy, oz, dx, dy, dz, Infinity);
      const m = tri < 0 ? -1 : material[tri]!;
      if (m < 0 || m >= materialCount) {
        let er = 0;
        let eg = 0;
        let eb = 0;
        let other = 0;
        if (m < 0) {
          if (!hasSky) break;
          skyAt(dy);
          er = air[0]!;
          eg = air[1]!;
          eb = air[2]!;
          if (density > 0) other = portalDensity(lx, ly, lz, dx, dy, dz, askedAll);
        } else {
          const i = m - materialCount;
          const e = i * EMITTER;
          const cos = -(dx * emitters[e + 9]! + dy * emitters[e + 10]! + dz * emitters[e + 11]!);
          if (cos <= 0) break;
          er = emitters[e + 14]!;
          eg = emitters[e + 15]!;
          eb = emitters[e + 16]!;
          if (density > 0) {
            const d = travelled + hit[0]!;
            other = (chance(i, lx, ly, lz, askedAll) * d * d) / (cos * emitters[e + 12]!);
          }
        }
        const w = density > 0 ? density / (density + other) : 1;
        if (surface) {
          rest[0]! += tr * er * w;
          rest[1]! += tg * eg * w;
          rest[2]! += tb * eb * w;
        } else {
          // Capped, or the edge of a lamp would be a staircase.
          const k = Math.min(1, clamp / (luminance(er, eg, eb) || 1));
          film[at + FILM.direct]! += er * k;
          film[at + FILM.direct + 1]! += eg * k;
          film[at + FILM.direct + 2]! += eb * k;
        }
        break;
      }

      const t = hit[0]!;
      const bu = hit[1]!;
      const bv = hit[2]!;
      const x = ox + dx * t;
      const y = oy + dy * t;
      const z = oz + dz * t;
      const facing =
        dx * normals[tri * 3]! + dy * normals[tri * 3 + 1]! + dz * normals[tri * 3 + 2]!;
      const flip = facing > 0 ? -1 : 1;
      const gx = normals[tri * 3]! * flip;
      const gy = normals[tri * 3 + 1]! * flip;
      const gz = normals[tri * 3 + 2]! * flip;
      const block = 1 + depth * PAIRS;
      const mo = m * MATERIAL;
      const opacity = materials[mo + 5]!;

      if (opacity < 1) {
        sampler.pair(block + 12 + (sheets & 3));
        const mirror = sheet(Math.abs(facing));
        if (++sheets > MAX_SHEETS) break;
        if (u[0]! < mirror) {
          const k = 2 * (dx * gx + dy * gy + dz * gz);
          dx -= k * gx;
          dy -= k * gy;
          dz -= k * gz;
          ox = lx = x + gx * epsilon;
          oy = ly = y + gy * epsilon;
          oz = lz = z + gz * epsilon;
          density = 0;
          travelled = 0;
          if (!surface) {
            surface = true;
            for (let k3 = 0; k3 < 3; k3++) film[at + FILM.glossAlbedo + k3]! += 1;
            film[at + FILM.normal]! += gx;
            film[at + FILM.normal + 1]! += gy;
            film[at + FILM.normal + 2]! += gz;
            film[at + FILM.position]! += x;
            film[at + FILM.position + 1]! += y;
            film[at + FILM.position + 2]! += z;
            film[at + FILM.surface]! += 1;
          }
          continue;
        }
        if (u[1]! >= opacity) {
          travelled += t + epsilon;
          ox = x + dx * epsilon;
          oy = y + dy * epsilon;
          oz = z + dz * epsilon;
          continue;
        }
      }

      const er = materials[mo + 6]!;
      const eg = materials[mo + 7]!;
      const eb = materials[mo + 8]!;
      if (er + eg + eb > 0) {
        if (surface) {
          rest[0]! += tr * er;
          rest[1]! += tg * eg;
          rest[2]! += tb * eb;
        } else {
          film[at + FILM.direct]! += er;
          film[at + FILM.direct + 1]! += eg;
          film[at + FILM.direct + 2]! += eb;
        }
      }
      if (depth >= maxBounces) break;

      let cr = materials[mo]!;
      let cg = materials[mo + 1]!;
      let cb = materials[mo + 2]!;
      let rough = materials[mo + 4]!;
      ns[0] = gx;
      ns[1] = gy;
      ns[2] = gz;
      const texture = materials[mo + 9]!;
      if (texture >= 0) {
        const a = tri * 6;
        const bw = 1 - bu - bv;
        fetch(
          texture,
          uvs[a]! * bw + uvs[a + 2]! * bu + uvs[a + 4]! * bv,
          uvs[a + 1]! * bw + uvs[a + 3]! * bu + uvs[a + 5]! * bv,
        );
        cr *= tex[0]!;
        cg *= tex[1]!;
        cb *= tex[2]!;
        rough *= tex[3]!;
        if (depth === 0 && textures[texture]!.normalStep > 0) {
          tilt(tri);
          if (-(dx * ns[0]! + dy * ns[1]! + dz * ns[2]!) < 0.02) {
            ns[0] = gx;
            ns[1] = gy;
            ns[2] = gz;
          }
        }
      }
      // After a matte bounce, sharp gloss only makes bright specks nobody can clean.
      if (soft && rough < 0.6) rough = 0.6;
      bsdf.setup(ns[0]!, ns[1]!, ns[2]!, -dx, -dy, -dz, cr, cg, cb, materials[mo + 3]!, rough);
      const primary = !surface;
      if (primary) {
        surface = true;
        const c = bsdf.albedo;
        for (let k = 0; k < 6; k++) film[at + FILM.diffuseAlbedo + k]! += c[k]!;
        da = Math.max(1e-3, luminance(c[0]!, c[1]!, c[2]!));
        ga = Math.max(1e-3, luminance(c[3]!, c[4]!, c[5]!));
        for (let k = 0; k < 3; k++) film[at + FILM.normal + k]! += ns[k]!;
        film[at + FILM.position]! += x;
        film[at + FILM.position + 1]! += y;
        film[at + FILM.position + 2]! += z;
        film[at + FILM.roughness]! += rough;
        film[at + FILM.surface]! += 1;
      }

      ox = x + gx * epsilon;
      oy = y + gy * epsilon;
      oz = z + gz * epsilon;
      lx = ox;
      ly = oy;
      lz = oz;

      // Aim at the lamps and the windows.
      askedAll = depth === 0 && emitterCount <= ASK_ALL;
      let from = 0;
      let to = emitterCount;
      let picked = 1;
      if (!askedAll && emitterCount > 0) {
        let sum = 0;
        for (let i = 0; i < emitterCount; i++) sum += worth(i, ox, oy, oz);
        if (sum > 0) {
          sampler.pair(block + 2);
          let k = u[0]! * sum;
          let i = 0;
          let w = worth(0, ox, oy, oz);
          while (k >= w && i < emitterCount - 1) {
            k -= w;
            w = worth(++i, ox, oy, oz);
          }
          from = i;
          to = i + 1;
          picked = w / sum;
        } else to = 0;
      }
      for (let i = from; i < to; i++) {
        const e = i * EMITTER;
        sampler.pair(block + 4 + (askedAll ? i : 0));
        const a = u[0]! - 0.5;
        const b = u[1]! - 0.5;
        let wx = emitters[e]! + emitters[e + 3]! * a + emitters[e + 6]! * b - ox;
        let wy = emitters[e + 1]! + emitters[e + 4]! * a + emitters[e + 7]! * b - oy;
        let wz = emitters[e + 2]! + emitters[e + 5]! * a + emitters[e + 8]! * b - oz;
        const d2 = wx * wx + wy * wy + wz * wz;
        const d = Math.sqrt(d2);
        wx /= d;
        wy /= d;
        wz /= d;
        let cos = -(wx * emitters[e + 9]! + wy * emitters[e + 10]! + wz * emitters[e + 11]!);
        const portal = i >= lightCount;
        if (portal) cos = Math.abs(cos);
        if (cos <= 1e-6 || wx * gx + wy * gy + wz * gz <= 0) continue;
        if (!bsdf.evaluate(wx, wy, wz)) continue;
        const aim = portal
          ? portalDensity(ox, oy, oz, wx, wy, wz, askedAll)
          : (picked * d2) / (cos * emitters[e + 12]!);
        let r = emitters[e + 14]!;
        let g = emitters[e + 15]!;
        let bl = emitters[e + 16]!;
        if (portal) {
          skyAt(wy);
          r = air[0]!;
          g = air[1]!;
          bl = air[2]!;
        }
        // Light too weak to notice is asked for now and then, and counted for the rest.
        let boost = 1;
        if (!primary && faint > 0) {
          const most = (Math.max(tr * r, tg * g, tb * bl) * (f[1]! + f[4]!)) / (aim + f[6]!);
          if (most < faint) {
            sampler.pair(block + 10);
            const live = Math.max(0.1, most / faint);
            if (u[0]! >= live) continue;
            boost = 1 / live;
          }
        }
        rays++;
        const open = ix.passes(ox, oy, oz, wx, wy, wz, portal ? Infinity : d - 1e-4);
        if (open === 0) continue;
        const w = (open * boost) / (aim + f[6]!);
        if (primary) {
          first[0]! += r * f[0]! * w;
          first[1]! += g * f[1]! * w;
          first[2]! += bl * f[2]! * w;
          first[3]! += r * f[3]! * w;
          first[4]! += g * f[4]! * w;
          first[5]! += bl * f[5]! * w;
        } else {
          rest[0]! += tr * r * (f[0]! + f[3]!) * w;
          rest[1]! += tg * g * (f[1]! + f[4]!) * w;
          rest[2]! += tb * bl * (f[2]! + f[5]!) * w;
        }
      }
      if (sun.length > 0 && sun[0]! * gx + sun[1]! * gy + sun[2]! * gz > -0.05) {
        sampler.pair(block + 3);
        const c = 1 - u[0]! * (1 - sun[6]!);
        const s = Math.sqrt(Math.max(0, 1 - c * c));
        const phi = 2 * Math.PI * u[1]!;
        const p = s * Math.cos(phi);
        const q = s * Math.sin(phi);
        const nx = sun[0]!;
        const ny = sun[1]!;
        const nz = sun[2]!;
        const sign = nz >= 0 ? 1 : -1;
        const k = -1 / (sign + nz);
        const v = nx * ny * k;
        const wx = p * (1 + sign * nx * nx * k) + q * v + c * nx;
        const wy = p * sign * v + q * (sign + ny * ny * k) + c * ny;
        const wz = -p * sign * nx - q * ny + c * nz;
        if (wx * gx + wy * gy + wz * gz > 0 && bsdf.evaluate(wx, wy, wz)) {
          rays++;
          const open = ix.passes(ox, oy, oz, wx, wy, wz, Infinity);
          if (open > 0) {
            if (primary)
              for (let k6 = 0; k6 < 6; k6++) first[k6]! += sun[3 + (k6 % 3)]! * f[k6]! * open;
            else {
              rest[0]! += tr * sun[3]! * (f[0]! + f[3]!) * open;
              rest[1]! += tg * sun[4]! * (f[1]! + f[4]!) * open;
              rest[2]! += tb * sun[5]! * (f[2]! + f[5]!) * open;
            }
          }
        }
      }

      // Go on.
      sampler.pair(block + 1);
      const lobe = u[0]!;
      const roulette = u[1]!;
      sampler.pair(block);
      if (!bsdf.sample(lobe, u[0]!, u[1]!)) break;
      dx = f[7]!;
      dy = f[8]!;
      dz = f[9]!;
      if (dx * gx + dy * gy + dz * gz <= 0) break;
      density = f[6]!;
      travelled = 0;
      if (primary) {
        share[0] = f[0]! / (f[0]! + f[3]! || 1);
        share[1] = f[1]! / (f[1]! + f[4]! || 1);
        share[2] = f[2]! / (f[2]! + f[5]! || 1);
      }
      tr *= (f[0]! + f[3]!) / density;
      tg *= (f[1]! + f[4]!) / density;
      tb *= (f[2]! + f[5]!) / density;
      if (clamp < Infinity && (rough > 0.3 || f[0]! + f[1]! + f[2]! > f[3]! + f[4]! + f[5]!))
        soft = true;
      depth++;
      if (depth >= 2) {
        const live = Math.min(0.95, Math.max(tr, tg, tb));
        if (roulette >= live) break;
        n = 1 / live;
        tr *= n;
        tg *= n;
        tb *= n;
      }
    }

    if (!surface) return;
    const bright = luminance(rest[0]!, rest[1]!, rest[2]!);
    const k = bright > clamp ? clamp / bright : 1;
    let ld = 0;
    let lg = 0;
    for (let c = 0; c < 3; c++) {
      const v = rest[c]! * k;
      const body = first[c]! + v * share[c]!;
      const gloss = first[c + 3]! + v * (1 - share[c]!);
      film[at + FILM.diffuse + c]! += body;
      film[at + FILM.gloss + c]! += gloss;
      const w = c === 0 ? 0.2126 : c === 1 ? 0.7152 : 0.0722;
      ld += w * body;
      lg += w * gloss;
    }
    ld /= da;
    lg /= ga;
    film[at + FILM.diffuseMoment]! += ld * ld;
    film[at + FILM.glossMoment]! += lg * lg;
  };

  return {
    render: (film, x0, y0, x1, y1, s0, s1) => {
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) for (let s = s0; s < s1; s++) path(film, x, y, s);
    },
    rays: () => rays,
  };
}
