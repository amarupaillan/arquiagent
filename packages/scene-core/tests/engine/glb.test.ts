import { describe, expect, it } from "vitest";
import { labelGlb, parseGlb, readParts, writeGlb } from "../../src/engine/glb.ts";
import { prism, rect, solid } from "./samples.ts";

/** One triangle at (1, 2, 3) (4, 2, 3) (1, 2, 5) metres, under a node that moves and scales it. */
const tiny = (): Uint8Array => {
  const bin = new Uint8Array(44);
  new Float32Array(bin.buffer, 0, 9).set([1, 2, 3, 4, 2, 3, 1, 2, 5]);
  new Uint16Array(bin.buffer, 36, 3).set([0, 1, 2]);
  return writeGlb({
    json: {
      asset: { version: "2.0" },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ name: "p0", mesh: 0, translation: [1, 0, 0], scale: [2, 1, 1] }],
      meshes: [{ name: "p0", primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
        { bufferView: 1, componentType: 5123, count: 3, type: "SCALAR" },
      ],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: 36 },
        { buffer: 0, byteOffset: 36, byteLength: 6 },
      ],
      buffers: [{ byteLength: 44 }],
    },
    bin,
  });
};

describe("glb", () => {
  it("reads positions back in plan axes and mm, with the transform of the node", () => {
    const [part] = readParts(tiny());
    // glTF (x, y, z) m is plan (x, z, y) mm
    expect([...(part?.positions ?? [])]).toEqual([
      3000, 3000, 2000, 9000, 3000, 2000, 3000, 5000, 2000,
    ]);
  });

  it("puts the id and the data of the solid on its node, whatever the id holds", () => {
    const id = 'e2/"puerta" ñ 日本\n';
    const s = { ...solid(id, prism(rect(0, 0, 1, 1), 0, 1), "equipment"), assumed: true };
    const labelled = labelGlb(tiny(), new Map([["p0", id]]), [s]);
    const [part] = readParts(labelled);
    expect(part?.name).toBe(id);
    expect(part?.extras).toEqual({
      entity: s.entity,
      entity_type: "equipment",
      state: "new",
      assumed: true,
    });
    expect(labelled.byteLength % 4).toBe(0);
    expect(new DataView(labelled.buffer, labelled.byteOffset).getUint32(8, true)).toBe(
      labelled.byteLength,
    );
    expect(parseGlb(labelled).bin.byteLength).toBe(44);
  });

  it.each([
    ["empty", new Uint8Array()],
    ["text", new TextEncoder().encode("esto no es un modelo 3D, es texto")],
    ["cut short", tiny().slice(0, 100)],
  ])("refuses a file that is %s", (_, bytes) => {
    expect(() => readParts(bytes)).toThrow(/archivo 3D/);
  });
});
