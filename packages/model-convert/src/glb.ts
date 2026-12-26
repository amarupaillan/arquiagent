import { writeGlb } from "@arquiagent/scene-core/glb";

import { LIMITS } from "./limits.ts";

/** Triangles of one colour, in metres, Y up. Three numbers per corner, three corners per triangle. */
export interface Part {
  readonly color: readonly [number, number, number];
  readonly positions: number[];
  readonly normals: number[];
}

export class Refused extends Error {
  readonly why: "too_heavy" | "damaged" | "empty" | "apart";
  constructor(why: Refused["why"]) {
    super(why);
    this.why = why;
  }
}

/** Collects triangles by colour, so a file with thousands of screws ends up as a few meshes. */
export class Parts {
  private readonly byColor = new Map<string, Part>();
  private triangles = 0;

  /** One triangle: nine coordinates and nine numbers of normals. */
  add(color: Part["color"], position: readonly number[], normal: readonly number[]): void {
    if (!position.every(Number.isFinite)) throw new Refused("damaged");
    this.triangles += 1;
    if (this.triangles > LIMITS.triangles) throw new Refused("too_heavy");
    const key = color.map((c) => Math.round(c * 255)).join();
    let part = this.byColor.get(key);
    if (!part) this.byColor.set(key, (part = { color, positions: [], normals: [] }));
    part.positions.push(...position);
    part.normals.push(...(isUsable(normal) ? normal : flat(position)));
  }

  toGlb(): Uint8Array {
    if (this.byColor.size === 0) throw new Refused("empty");
    const chunks: Buffer[] = [];
    let offset = 0;
    const bufferViews: object[] = [];
    const accessors: object[] = [];
    const view = (data: Float32Array | Uint32Array, target: number, accessor: object): number => {
      const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
      bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.byteLength, target });
      accessors.push({ bufferView: bufferViews.length - 1, ...accessor });
      chunks.push(bytes);
      offset += bytes.byteLength;
      return accessors.length - 1;
    };
    const materials: object[] = [];
    const primitives = [...this.byColor.values()].map((part) => {
      const { position, normal, index, min, max } = shared(part);
      materials.push({
        doubleSided: true,
        pbrMetallicRoughness: {
          baseColorFactor: [...part.color, 1],
          metallicFactor: 0,
          roughnessFactor: 0.6,
        },
      });
      const count = position.length / 3;
      return {
        attributes: {
          POSITION: view(position, 34962, {
            componentType: 5126,
            count,
            type: "VEC3",
            min,
            max,
          }),
          NORMAL: view(normal, 34962, { componentType: 5126, count, type: "VEC3" }),
        },
        indices: view(index, 34963, { componentType: 5125, count: index.length, type: "SCALAR" }),
        material: materials.length - 1,
      };
    });
    const json = {
      asset: { version: "2.0", generator: "arquiagent" },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives }],
      materials,
      accessors,
      bufferViews,
      buffers: [{ byteLength: offset }],
    };
    const glb = writeGlb({
      json: json as unknown as Parameters<typeof writeGlb>[0]["json"],
      bin: Buffer.concat(chunks),
    });
    if (glb.byteLength > LIMITS.outputBytes) throw new Refused("too_heavy");
    return glb;
  }
}

/** Equal corners once: three times less weight in a usual file. */
function shared({ positions, normals }: Part) {
  const seen = new Map<string, number>();
  const position: number[] = [];
  const normal: number[] = [];
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const index = new Uint32Array(positions.length / 3);
  for (let i = 0; i < index.length; i += 1) {
    const at = i * 3;
    const p = [0, 1, 2].map((k) => Math.fround(positions[at + k] ?? 0));
    const n = [0, 1, 2].map((k) => Math.round((normals[at + k] ?? 0) * 1000) / 1000);
    const key = `${p.join()}|${n.join()}`;
    let known = seen.get(key);
    if (known === undefined) {
      known = seen.size;
      seen.set(key, known);
      position.push(...p);
      normal.push(...unit(n));
      p.forEach((value, k) => {
        min[k] = Math.min(min[k] ?? value, value);
        max[k] = Math.max(max[k] ?? value, value);
      });
    }
    index[i] = known;
  }
  return {
    position: Float32Array.from(position),
    normal: Float32Array.from(normal),
    index,
    min,
    max,
  };
}

const isUsable = (normal: readonly number[]): boolean =>
  normal.length === 9 &&
  [0, 3, 6].every((i) => Math.hypot(normal[i] ?? 0, normal[i + 1] ?? 0, normal[i + 2] ?? 0) > 0.5);

const unit = (v: readonly number[]): number[] => {
  const length = Math.hypot(...v);
  return length > 0 ? v.map((x) => x / length) : [0, 1, 0];
};

/** The same normal in the three corners: what a flat face looks like. */
function flat(p: readonly number[]): number[] {
  const side = (to: number): number[] => [0, 1, 2].map((k) => (p[to + k] ?? 0) - (p[k] ?? 0));
  const [[ax = 0, ay = 0, az = 0], [bx = 0, by = 0, bz = 0]] = [side(3), side(6)];
  const n = unit([ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx]);
  return [...n, ...n, ...n];
}
