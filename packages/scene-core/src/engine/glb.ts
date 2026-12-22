import type { Solid } from "../types.ts";
import { EngineError } from "./errors.ts";

/** The little of glTF 2.0 that the engine writes and we need. */
interface Node {
  name?: string;
  mesh?: number;
  children?: number[];
  matrix?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
  extras?: unknown;
  extensions?: unknown;
}

interface Accessor {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: string;
}

export interface Gltf {
  asset: { version: string; extras?: unknown };
  scene?: number;
  scenes?: { nodes?: number[] }[];
  nodes?: Node[];
  meshes?: {
    name?: string;
    primitives: { attributes: Record<string, number>; indices?: number; mode?: number }[];
  }[];
  accessors?: Accessor[];
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }[];
  buffers?: { byteLength: number }[];
  [other: string]: unknown;
}

export interface Glb {
  readonly json: Gltf;
  readonly bin: Uint8Array;
}

/** Triangles of one named node, in plan axes and mm, turning so that a solid has volume > 0. */
export interface Part {
  readonly name: string;
  readonly extras: unknown;
  readonly positions: Float64Array;
  readonly indices: Uint32Array;
}

const MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

const broken = (detail: string) => new EngineError(`El archivo 3D no se puede leer: ${detail}.`);

const need = <T>(value: T | undefined, what: string): T => {
  if (value === undefined) throw broken(what);
  return value;
};

export function parseGlb(bytes: Uint8Array): Glb {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 20 || view.getUint32(0, true) !== MAGIC) throw broken("no es un GLB");
  if (view.getUint32(8, true) !== bytes.byteLength) throw broken("está cortado");
  let json: Gltf | undefined;
  let bin = new Uint8Array();
  for (let at = 12; at + 8 <= bytes.byteLength;) {
    const length = view.getUint32(at, true);
    const type = view.getUint32(at + 4, true);
    const end = at + 8 + length;
    if (end > bytes.byteLength) throw broken("está cortado");
    const chunk = bytes.subarray(at + 8, end);
    if (type === JSON_CHUNK) {
      try {
        json = JSON.parse(new TextDecoder().decode(chunk)) as Gltf;
      } catch {
        throw broken("su índice está dañado");
      }
    } else if (type === BIN_CHUNK) {
      bin = new Uint8Array(chunk);
    }
    at = end;
  }
  return { json: need(json, "no trae índice"), bin };
}

export function writeGlb({ json, bin }: Glb): Uint8Array {
  const text = new TextEncoder().encode(JSON.stringify(json));
  const padded = (n: number) => Math.ceil(n / 4) * 4;
  const [jsonLength, binLength] = [padded(text.byteLength), padded(bin.byteLength)];
  const out = new Uint8Array(12 + 8 + jsonLength + 8 + binLength);
  const view = new DataView(out.buffer);
  const head = [MAGIC, 2, out.byteLength, jsonLength, JSON_CHUNK];
  for (const [i, v] of head.entries()) view.setUint32(i * 4, v, true);
  out.fill(0x20, 20, 20 + jsonLength);
  out.set(text, 20);
  view.setUint32(20 + jsonLength, binLength, true);
  view.setUint32(24 + jsonLength, BIN_CHUNK, true);
  out.set(bin, 28 + jsonLength);
  return out;
}

/** Puts back the id of each solid as the name of its node, with what the viewer needs to know. */
export function labelGlb(
  bytes: Uint8Array,
  names: ReadonlyMap<string, string>,
  solids: readonly Solid[],
): Uint8Array {
  const { json, bin } = parseGlb(bytes);
  const byId = new Map(solids.map((s) => [s.id, s]));
  const nodes = json.nodes?.map((node) => {
    const id = names.get(node.name ?? "");
    const solid = id === undefined ? undefined : byId.get(id);
    if (!solid) return node;
    const { entity, entity_type, state, assumed } = solid;
    return { ...node, name: solid.id, extras: { entity, entity_type, state, assumed } };
  });
  // Meshes carry the script's own part names, and one mesh may serve several nodes.
  const meshes = json.meshes?.map(({ primitives }) => ({ primitives }));
  return writeGlb({ json: { ...json, ...(nodes && { nodes }), ...(meshes && { meshes }) }, bin });
}

type Matrix = readonly number[]; // 3 rows of 4

const IDENTITY: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

function localMatrix(node: Node): Matrix {
  if (node.matrix) {
    const m = node.matrix;
    return [0, 1, 2].flatMap((r) => [0, 1, 2, 3].map((c) => need(m[c * 4 + r], "transformación")));
  }
  const [tx = 0, ty = 0, tz = 0] = node.translation ?? [];
  const [x = 0, y = 0, z = 0, w = 1] = node.rotation ?? [];
  const [sx = 1, sy = 1, sz = 1] = node.scale ?? [];
  return [
    ...[(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y - z * w) * sy, 2 * (x * z + y * w) * sz, tx],
    ...[2 * (x * y + z * w) * sx, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z - x * w) * sz, ty],
    ...[2 * (x * z - y * w) * sx, 2 * (y * z + x * w) * sy, (1 - 2 * (x * x + y * y)) * sz, tz],
  ];
}

const cell = (m: Matrix, r: number, c: number) => m[r * 4 + c] ?? 0;

const multiply = (m: Matrix, n: Matrix): Matrix =>
  [0, 1, 2].flatMap((r) =>
    [0, 1, 2, 3].map(
      (c) =>
        cell(m, r, 0) * cell(n, 0, c) +
        cell(m, r, 1) * cell(n, 1, c) +
        cell(m, r, 2) * cell(n, 2, c) +
        (c === 3 ? cell(m, r, 3) : 0),
    ),
  );

const determinant = (m: Matrix) =>
  cell(m, 0, 0) * (cell(m, 1, 1) * cell(m, 2, 2) - cell(m, 1, 2) * cell(m, 2, 1)) -
  cell(m, 0, 1) * (cell(m, 1, 0) * cell(m, 2, 2) - cell(m, 1, 2) * cell(m, 2, 0)) +
  cell(m, 0, 2) * (cell(m, 1, 0) * cell(m, 2, 1) - cell(m, 1, 1) * cell(m, 2, 0));

const WIDTH: Record<string, number> = { SCALAR: 1, VEC3: 3 };
const BYTES: Record<number, number> = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 };

function readAccessor({ json, bin }: Glb, index: number): number[] {
  const accessor = need(json.accessors?.[index], "falta un accesor");
  const range = need(json.bufferViews?.[accessor.bufferView ?? -1], "falta un bloque de datos");
  const width = need(WIDTH[accessor.type], "tipo de dato desconocido");
  const size = need(BYTES[accessor.componentType], "tipo de número desconocido");
  const stride = range.byteStride ?? width * size;
  const start = (range.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const { count } = accessor;
  if (!Number.isSafeInteger(count) || count < 0 || start < 0) throw broken("cuenta inválida");
  if (count > 0 && start + (count - 1) * stride + width * size > bin.byteLength) {
    throw broken("apunta fuera de sus datos");
  }
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < width; k++) {
      const at = start + i * stride + k * size;
      if (accessor.componentType === 5126) out.push(view.getFloat32(at, true));
      else if (accessor.componentType === 5125) out.push(view.getUint32(at, true));
      else if (accessor.componentType === 5123) out.push(view.getUint16(at, true));
      else out.push(view.getUint8(at));
    }
  }
  return out;
}

/** Every node with a mesh, in the order of the file. */
export function readParts(bytes: Uint8Array): Part[] {
  const glb = parseGlb(bytes);
  const { json } = glb;
  const parts: Part[] = [];
  const visit = (index: number, parent: Matrix, depth: number): void => {
    const node = need(json.nodes?.[index], "falta un nodo");
    if (depth > 32) throw broken("sus nodos dan vueltas");
    if (node.extensions !== undefined) throw broken("usa una extensión que no conocemos");
    const world = multiply(parent, localMatrix(node));
    if (node.mesh !== undefined) parts.push(readPart(glb, node, node.mesh, world));
    for (const child of node.children ?? []) visit(child, world, depth + 1);
  };
  for (const root of json.scenes?.[json.scene ?? 0]?.nodes ?? []) visit(root, IDENTITY, 0);
  return parts;
}

function readPart(glb: Glb, node: Node, mesh: number, m: Matrix): Part {
  const positions: number[] = [];
  const indices: number[] = [];
  // glTF to plan swaps two axes, which turns every triangle around; a mirrored node does too.
  const turned = determinant(m) > 0;
  for (const primitive of need(glb.json.meshes?.[mesh], "falta una malla").primitives) {
    if ((primitive.mode ?? 4) !== 4) throw broken("trae algo que no son triángulos");
    const raw = readAccessor(glb, need(primitive.attributes["POSITION"], "malla sin posiciones"));
    const base = positions.length / 3;
    const count = raw.length / 3;
    for (let i = 0; i < raw.length; i += 3) {
      const [x = 0, y = 0, z = 0] = [raw[i], raw[i + 1], raw[i + 2]];
      const row = (r: number) =>
        1000 * (cell(m, r, 0) * x + cell(m, r, 1) * y + cell(m, r, 2) * z + cell(m, r, 3));
      positions.push(row(0), row(2), row(1));
    }
    const order =
      primitive.indices === undefined
        ? Array.from({ length: count }, (_, i) => i)
        : readAccessor(glb, primitive.indices);
    if (order.length % 3 !== 0 || order.some((i) => i >= count)) throw broken("triángulos dañados");
    for (let i = 0; i < order.length; i += 3) {
      const [a = 0, b = 0, c = 0] = [order[i], order[i + 1], order[i + 2]];
      indices.push(base + a, base + (turned ? c : b), base + (turned ? b : c));
    }
  }
  return {
    name: node.name ?? "",
    extras: node.extras,
    positions: Float64Array.from(positions),
    indices: Uint32Array.from(indices),
  };
}
