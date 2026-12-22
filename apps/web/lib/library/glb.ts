import { type Gltf, parseGlb, writeGlb } from "@arquiagent/scene-core/glb";
import type { ModelBounds } from "@arquiagent/scene-core";

/** Un archivo que las necesita no se ve sin un decodificador aparte: se guarda, pero no se muestra. */
const NEEDS_DECODER =
  /^(?:KHR_draco_mesh_compression|EXT_meshopt_compression|KHR_meshopt_compression|KHR_texture_basisu|KHR_mesh_quantization)$/;
/** Nodos y mallas que se recorren: un archivo chico puede repetir la misma malla miles de veces. */
const MAX_STEPS = 50_000;
/** El índice de un modelo de verdad pesa poco: lo grande son los vértices y las fotos. */
const MAX_INDEX = 5 * 1024 * 1024;
const FLOAT = 5126;

type Vec = [number, number, number];
type Node = NonNullable<Gltf["nodes"]>[number];
/** 4×4 por columnas, como en glTF. */
type Matrix = readonly number[];
const IDENTITY: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/**
 * Tamaño de un GLB que la maqueta puede mostrar tal cual. null: está dañado, le faltan archivos o
 * necesita un decodificador.
 */
export function readyBounds(bytes: Uint8Array): ModelBounds | null {
  try {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.getUint32(12, true) > MAX_INDEX) return null;
    const { json } = parseGlb(bytes);
    const files = [...(json.buffers ?? []), ...((json.images as object[] | undefined) ?? [])];
    // Un archivo que pide otros por internet no se abre: diría a otro sitio quién lo está mirando.
    if (files.some((file) => "uri" in file)) return null;
    const required = (json.extensionsRequired as string[] | undefined) ?? [];
    if (required.some((name) => NEEDS_DECODER.test(name))) return null;
    return boundsOf(json);
  } catch {
    return null;
  }
}

function boundsOf(json: Gltf): ModelBounds | null {
  const min: Vec = [Infinity, Infinity, Infinity];
  const max: Vec = [-Infinity, -Infinity, -Infinity];
  let visited = 0;
  const visit = (index: number, parent: Matrix, depth: number): void => {
    const node = json.nodes?.[index];
    visited += 1;
    if (!node || depth > 32 || visited > MAX_STEPS) throw new Error("nodos dañados");
    const world = multiply(parent, matrixOf(node));
    for (const { attributes } of node.mesh === undefined
      ? []
      : (json.meshes?.[node.mesh]?.primitives ?? [])) {
      visited += 1;
      if (visited > MAX_STEPS) throw new Error("demasiadas mallas");
      // glTF obliga a decir el mínimo y el máximo de las posiciones: no hay que leer los vértices.
      const accessor = json.accessors?.[attributes["POSITION"] ?? -1] as
        { componentType: number; min?: number[]; max?: number[] } | undefined;
      if (accessor?.componentType !== FLOAT || !accessor.min || !accessor.max) {
        throw new Error("sin tamaño");
      }
      for (let corner = 0; corner < 8; corner += 1) {
        const p = [0, 1, 2].map((axis) =>
          Number((corner >> axis) & 1 ? accessor.max?.[axis] : accessor.min?.[axis]),
        );
        for (const axis of [0, 1, 2] as const) {
          const value =
            at(world, axis) * at(p, 0) +
            at(world, 4 + axis) * at(p, 1) +
            at(world, 8 + axis) * at(p, 2) +
            at(world, 12 + axis);
          min[axis] = Math.min(min[axis], value);
          max[axis] = Math.max(max[axis], value);
        }
      }
    }
    for (const child of node.children ?? []) visit(child, world, depth + 1);
  };
  for (const root of json.scenes?.[json.scene ?? 0]?.nodes ?? []) visit(root, IDENTITY, 0);
  const real = [0, 1, 2].every((axis) => {
    const size = at(max, axis) - at(min, axis);
    return Number.isFinite(size) && size > 0;
  });
  return real ? { min, max } : null;
}

const at = (list: readonly number[], index: number): number => list[index] ?? 0;

const multiply = (a: Matrix, b: Matrix): Matrix =>
  Array.from({ length: 16 }, (_, i) => {
    const [row, column] = [i % 4, i - (i % 4)];
    return [0, 1, 2, 3].reduce((sum, k) => sum + at(a, k * 4 + row) * at(b, column + k), 0);
  });

function matrixOf(node: Node): Matrix {
  if (node.matrix) return node.matrix;
  const [tx = 0, ty = 0, tz = 0] = node.translation ?? [];
  const [x = 0, y = 0, z = 0, w = 1] = node.rotation ?? [];
  const [sx = 1, sy = 1, sz = 1] = node.scale ?? [];
  return [
    ...[(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0],
    ...[2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0],
    ...[2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0],
    ...[tx, ty, tz, 1],
  ];
}

/** Junta un `.gltf` con sus archivos en un solo GLB. `files`: contenido por su `uri`. */
export function packGlb(gltf: Uint8Array, files: ReadonlyMap<string, Uint8Array>): Uint8Array {
  const json = JSON.parse(new TextDecoder().decode(gltf)) as Gltf;
  const chunks: Uint8Array[] = [];
  let length = 0;
  const append = (uri: unknown): { start: number; size: number } => {
    const bytes = files.get(decodeURIComponent(String(uri)));
    if (!bytes) throw new Error("falta un archivo del modelo");
    const start = length;
    const padded = new Uint8Array(Math.ceil(bytes.byteLength / 4) * 4);
    padded.set(bytes);
    chunks.push(padded);
    length += padded.byteLength;
    return { start, size: bytes.byteLength };
  };
  const starts = (json.buffers ?? []).map(
    (buffer) => append((buffer as { uri?: string }).uri).start,
  );
  const bufferViews = (json.bufferViews ?? []).map((view) => ({
    ...view,
    buffer: 0,
    byteOffset: (view.byteOffset ?? 0) + at(starts, view.buffer),
  }));
  const images = ((json.images as Array<{ uri?: string }> | undefined) ?? []).map(
    ({ uri, ...image }) => {
      if (uri === undefined) return image;
      const { start, size } = append(uri);
      bufferViews.push({ buffer: 0, byteOffset: start, byteLength: size });
      const mimeType = /\.png$/i.test(uri) ? "image/png" : "image/jpeg";
      return { ...image, mimeType, bufferView: bufferViews.length - 1 };
    },
  );
  return writeGlb({
    json: {
      ...json,
      buffers: [{ byteLength: length }],
      bufferViews,
      ...(images.length > 0 ? { images } : {}),
    },
    bin: new Uint8Array(Buffer.concat(chunks)),
  });
}
