/** A piece as glTF wants it: one list of triangles per material. */
export interface GlbPrimitive {
  readonly material: string;
  readonly position: Float32Array;
  readonly normal: Float32Array;
  /** With v = 0 at the TOP of the picture, as glTF has it. */
  readonly uv: Float32Array;
}

export interface GlbMesh {
  readonly name: string;
  readonly primitives: readonly GlbPrimitive[];
}

/**
 * Shapes in one GLB file. The materials only have a name: what they look like goes apart, because
 * glTF has no words for half of what a path tracer can do.
 */
export function encodeGlb(meshes: readonly GlbMesh[]): Uint8Array {
  const data: Uint8Array[] = [];
  const views: object[] = [];
  const accessors: object[] = [];
  const names = [...new Set(meshes.flatMap((m) => m.primitives.map((p) => p.material)))];
  let at = 0;
  const add = (values: Float32Array, type: "VEC3" | "VEC2", bounds = false): number => {
    data.push(new Uint8Array(values.buffer, values.byteOffset, values.byteLength));
    views.push({ buffer: 0, byteOffset: at, byteLength: values.byteLength, target: 34962 });
    at += values.byteLength;
    const count = values.length / (type === "VEC3" ? 3 : 2);
    const box = bounds ? boundsOf(values) : {};
    return (
      accessors.push({
        bufferView: views.length - 1,
        componentType: 5126,
        count,
        type,
        ...box,
      }) - 1
    );
  };
  const full = meshes.filter((m) => m.primitives.some((p) => p.position.length > 0));
  const gltf = {
    asset: { version: "2.0", generator: "arquiagent" },
    scene: 0,
    scenes: [{ nodes: full.map((_, i) => i) }],
    nodes: full.map((m, i) => ({ mesh: i, name: m.name })),
    meshes: full.map((m) => ({
      name: m.name,
      primitives: m.primitives
        .filter((p) => p.position.length > 0)
        .map((p) => ({
          attributes: {
            POSITION: add(p.position, "VEC3", true),
            NORMAL: add(p.normal, "VEC3"),
            TEXCOORD_0: add(p.uv, "VEC2"),
          },
          material: names.indexOf(p.material),
        })),
    })),
    materials: names.map((name) => ({ name, doubleSided: true })),
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: at }],
  };
  const text = Buffer.from(JSON.stringify(gltf), "utf8");
  const json = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const head = Buffer.alloc(20);
  head.write("glTF", 0, "latin1");
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(28 + json.length + at, 8);
  head.writeUInt32LE(json.length, 12);
  head.write("JSON", 16, "latin1");
  const body = Buffer.alloc(8);
  body.writeUInt32LE(at, 0);
  body.write("BIN\0", 4, "latin1");
  return Buffer.concat([head, json, body, ...data]);
}

function boundsOf(values: Float32Array): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i] as number;
    min[i % 3] = Math.min(min[i % 3] as number, v);
    max[i % 3] = Math.max(max[i % 3] as number, v);
  }
  return { min, max };
}
