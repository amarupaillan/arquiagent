import { glossTable } from "./bsdf.ts";
import { buildBvh, shared } from "./bvh.ts";
import type { Bvh } from "./bvh.ts";
import type { Rect, RenderCamera, RenderScene, Rgb, Xyz } from "./types.ts";

/** Numbers per material: colour, metalness, roughness, opacity, emissive, texture index. */
export const MATERIAL = 10;
/** Numbers per emitter: centre, u, v, normal, area, strength, radiance. */
export const EMITTER = 17;

export interface PackedTexture {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
  readonly roughness: Uint8Array;
  readonly normal: Uint8Array;
  readonly roughnessStep: number;
  readonly normalStep: number;
}

/** The scene in shared memory, ready to trace. Sent to every worker without copying. */
export interface Packed {
  readonly bvh: Bvh;
  /** Per triangle, in leaf order. From `materialCount` on it is a light. */
  readonly material: Int32Array;
  readonly normals: Float64Array;
  readonly uvs: Float32Array;
  readonly materials: Float64Array;
  readonly materialCount: number;
  readonly textures: readonly PackedTexture[];
  /** Lights first, then portals. */
  readonly emitters: Float64Array;
  readonly lightCount: number;
  readonly portalCount: number;
  /** Zenith, horizon, ground. */
  readonly sky: readonly number[];
  readonly hasSky: boolean;
  /** Direction, irradiance, cosine of the radius; empty without sun. */
  readonly sun: readonly number[];
  readonly gloss: Float32Array;
  readonly camera: RenderCamera;
  /** How far a new ray starts from the surface. */
  readonly epsilon: number;
}

export const toLinear = (v: number): number =>
  v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;

export const luminance = (r: number, g: number, b: number): number =>
  0.2126 * r + 0.7152 * g + 0.0722 * b;

const cross = (a: Xyz, b: Xyz): Xyz => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const length = (a: Xyz): number => Math.hypot(a[0], a[1], a[2]);

function fail(what: string): never {
  throw new RangeError(`scene: ${what}`);
}

const checkNumbers = (
  name: string,
  values: ArrayLike<number>,
  size: number,
  min = -Infinity,
  max = Infinity,
): void => {
  if (values.length !== size) fail(`${name} needs ${size} numbers, it has ${values.length}`);
  for (let i = 0; i < size; i++)
    if (!(Number.isFinite(values[i]) && values[i]! >= min && values[i]! <= max))
      fail(`${name} has a wrong number (${values[i]}) at ${i}`);
};

function checkRect(name: string, r: Rect): void {
  checkNumbers(`${name}.center`, r.center, 3);
  checkNumbers(`${name}.u`, r.u, 3);
  checkNumbers(`${name}.v`, r.v, 3);
  if (!(length(cross(r.u, r.v)) > 0)) fail(`${name} has no area`);
}

export function checkScene(scene: RenderScene): void {
  const { triangles, materials, lights, sky, sun, portals = [], camera } = scene;
  const n = triangles.material.length;
  // The leaf code keeps 28 bits for the first triangle.
  if (n > 20_000_000) fail("too many triangles");
  checkNumbers("triangles.positions", triangles.positions, n * 9);
  if (triangles.uvs) checkNumbers("triangles.uvs", triangles.uvs, n * 6);
  for (let i = 0; i < n; i++)
    if (triangles.material[i]! >= materials.length)
      fail(`triangle ${i} uses material ${triangles.material[i]}, there are ${materials.length}`);
  materials.forEach((m, i) => {
    const name = `materials[${i}]`;
    checkNumbers(`${name}.color`, m.color, 3, 0, 1);
    checkNumbers(
      `${name} metalness, roughness, opacity`,
      [m.metalness, m.roughness, m.opacity ?? 1],
      3, 0, 1,
    ); // prettier-ignore
    if (m.emissive) checkNumbers(`${name}.emissive`, m.emissive, 3, 0);
    const t = m.texture;
    if (!t) return;
    const pixels = t.width * t.height;
    if (!(Number.isInteger(t.width) && Number.isInteger(t.height) && pixels > 0))
      fail(`${name}.texture has a wrong size`);
    if (t.rgba.length !== pixels * 4) fail(`${name}.texture.rgba does not match its size`);
    if (t.roughness && ![1, 3, 4].includes(t.roughness.length / pixels))
      fail(`${name}.texture.roughness does not match its size`);
    if (t.normal && ![3, 4].includes(t.normal.length / pixels))
      fail(`${name}.texture.normal does not match its size`);
  });
  lights.forEach((l, i) => {
    checkRect(`lights[${i}]`, l);
    checkNumbers(`lights[${i}].radiance`, l.radiance, 3, 0);
  });
  portals.forEach((p, i) => checkRect(`portals[${i}]`, p));
  if (sky) for (const k of ["zenith", "horizon", "ground"] as const) checkNumbers(k, sky[k], 3, 0);
  if (sun) {
    checkNumbers("sun.direction", sun.direction, 3);
    checkNumbers("sun.irradiance", sun.irradiance, 3, 0);
    checkNumbers("sun.radius_deg", [sun.radius_deg ?? 0.27], 1, 0, 45);
    if (!(length(sun.direction) > 0)) fail("sun.direction is zero");
  }
  checkNumbers("camera.position", camera.position, 3);
  checkNumbers("camera.target", camera.target, 3);
  checkNumbers("camera.fov_deg", [camera.fov_deg], 1, 0.01, 170);
  if (camera.position.every((v, k) => v === camera.target[k]))
    fail("the camera looks at its own position");
}

export function packScene(scene: RenderScene): Packed {
  const { triangles, lights, sky, sun } = scene;
  const portals = sky ? (scene.portals ?? []) : [];
  const n = triangles.material.length;
  const total = n + lights.length * 2;

  const emitters = shared.f64((lights.length + portals.length) * EMITTER);
  const positions = new Float32Array(total * 9);
  positions.set(triangles.positions);
  const meanSky = (k: 0 | 1 | 2): number => (sky ? (sky.zenith[k] + sky.horizon[k]) / 2 : 0);
  const put = (i: number, r: Rect, rgb: Rgb): void => {
    const c = cross(r.u, r.v);
    const area = length(c);
    emitters.set(
      [...r.center, ...r.u, ...r.v, c[0] / area, c[1] / area, c[2] / area, area,
       luminance(...rgb) * area, ...rgb],
      i * EMITTER,
    ); // prettier-ignore
  };
  lights.forEach((l, i) => {
    const c = cross(l.u, l.v);
    const area = length(c);
    // Half a millimetre out, so a panel drawn flush with the ceiling is not hidden by it.
    const at = (k: 0 | 1 | 2): number => l.center[k] + (c[k] / area) * 5e-4;
    put(i, { center: [at(0), at(1), at(2)], u: l.u, v: l.v }, l.radiance);
    const corner = (s: number, t: number): number[] =>
      ([0, 1, 2] as const).map((k) => at(k) + l.u[k] * s + l.v[k] * t);
    const [a, b, d, e] = [
      corner(-0.5, -0.5),
      corner(0.5, -0.5),
      corner(0.5, 0.5),
      corner(-0.5, 0.5),
    ];
    positions.set([...a, ...b, ...d, ...a, ...d, ...e], (n + i * 2) * 9);
  });
  portals.forEach((p, i) => put(lights.length + i, p, [meanSky(0), meanSky(1), meanSky(2)]));

  const bvh = buildBvh(positions);
  const material = shared.i32(total);
  const normals = shared.f64(total * 3);
  const uvs = shared.f32(total * 6);
  let reach = 1;
  for (let i = 0; i < total; i++) {
    const t = bvh.order[i]!;
    material[i] = t < n ? triangles.material[t]! : scene.materials.length + Math.floor((t - n) / 2);
    if (triangles.uvs && t < n) uvs.set(triangles.uvs.subarray(t * 6, t * 6 + 6), i * 6);
    const e = bvh.tris.subarray(i * 9, i * 9 + 9);
    for (const v of e) reach = Math.max(reach, Math.abs(v));
    const c = cross([e[3]!, e[4]!, e[5]!], [e[6]!, e[7]!, e[8]!]);
    const l = length(c) || 1;
    normals.set([c[0] / l, c[1] / l, c[2] / l], i * 3);
  }

  const materials = shared.f64(scene.materials.length * MATERIAL);
  const textures: PackedTexture[] = [];
  scene.materials.forEach((m, i) => {
    let texture = -1;
    if (m.texture && triangles.uvs) {
      const { width, height, rgba, roughness, normal } = m.texture;
      const pixels = width * height;
      texture = textures.length;
      textures.push({
        width,
        height,
        rgba: shared.u8(rgba),
        roughness: shared.u8(roughness ?? []),
        normal: shared.u8(normal ?? []),
        roughnessStep: (roughness?.length ?? 0) / pixels,
        normalStep: (normal?.length ?? 0) / pixels,
      });
    }
    materials.set(
      [...m.color.map(toLinear), m.metalness, m.roughness, m.opacity ?? 1,
       ...(m.emissive ?? [0, 0, 0]), texture],
      i * MATERIAL,
    ); // prettier-ignore
  });

  const s = sun ? length(sun.direction) : 1;
  return {
    bvh,
    material,
    normals,
    uvs,
    materials,
    materialCount: scene.materials.length,
    textures,
    emitters,
    lightCount: lights.length,
    portalCount: portals.length,
    sky: sky ? [...sky.zenith, ...sky.horizon, ...sky.ground] : [0, 0, 0, 0, 0, 0, 0, 0, 0],
    hasSky: sky !== undefined,
    sun: sun
      ? [
          ...sun.direction.map((v) => v / s),
          ...sun.irradiance,
          Math.cos(((sun.radius_deg ?? 0.27) * Math.PI) / 180),
        ]
      : [],
    gloss: glossTable(),
    camera: scene.camera,
    epsilon: 2e-6 * reach + 1e-6,
  };
}
