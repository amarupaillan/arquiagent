import { type BufferGeometry, Color, type Material, Matrix4, type Mesh, Vector3 } from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";

import { type Part, Parts, Refused } from "./glb.ts";
import type { Format, Size } from "./limits.ts";
import { readStep } from "./step.ts";

const GREY: Part["color"] = [0.72, 0.73, 0.75];
/** Z up to Y up. What looked to -Y, the usual front of a drawing, looks to +Z, the front of glTF. */
const Z_UP = new Matrix4().makeRotationX(-Math.PI / 2);

/** Metres and Y up when the file says its units. An OBJ never does: it keeps the numbers it had. */
export async function toGlb(bytes: Uint8Array, format: Format, like?: Size): Promise<Uint8Array> {
  const parts = new Parts();
  if (format === "step") {
    await readStep(bytes, (color, position, normal) =>
      parts.add(color ?? GREY, position.flatMap(upright), normal.flatMap(upright)),
    );
    return parts.toGlb();
  }
  const root = format === "fbx" ? readFbx(bytes) : readObj(bytes, like);
  root.updateMatrixWorld(true);
  root.traverse((node) => {
    if ((node as Mesh).isMesh) addMesh(parts, node as Mesh);
  });
  return parts.toGlb();
}

const upright = ([x, y, z]: readonly [number, number, number]): number[] => [x, z, -y];

function readFbx(bytes: Uint8Array) {
  const file = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const root = new FBXLoader().parse(file as ArrayBuffer, "");
  // FBX counts in centimetres, times the factor the file gives.
  const factor = Number(root.userData["unitScaleFactor"] ?? 1);
  root.scale.multiplyScalar((Number.isFinite(factor) && factor > 0 ? factor : 1) / 100);
  return root;
}

function readObj(bytes: Uint8Array, like: Size | undefined) {
  const root = new OBJLoader().parse(new TextDecoder().decode(bytes));
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = min.clone().negate();
  root.traverse((node) => {
    const { geometry } = node as Partial<Mesh>;
    geometry?.computeBoundingBox();
    if (!geometry?.boundingBox) return;
    min.min(geometry.boundingBox.min);
    max.max(geometry.boundingBox.max);
  });
  const { x, y, z } = max.sub(min);
  // Y up is the custom. Only the known size of the product can say otherwise.
  if (like && misfit([x, z, y], like) + 0.05 < misfit([x, y, z], like)) root.applyMatrix4(Z_UP);
  return root;
}

/** How far the proportions (across, up, deep) are from the product, turned either way. */
function misfit([a, up, b]: readonly [number, number, number], { w, d, h }: Size): number {
  const off = (along: number, deep: number): number => {
    const logs = [Math.log(along / w), Math.log(up / h), Math.log(deep / d)];
    return Math.max(...logs) - Math.min(...logs);
  };
  const best = Math.min(off(a, b), off(b, a));
  return Number.isFinite(best) ? best : 0;
}

function addMesh(parts: Parts, mesh: Mesh): void {
  const geometry: BufferGeometry = mesh.geometry;
  const { position, normal } = geometry.attributes;
  if (!position) return;
  const index = geometry.index;
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const corners = index?.count ?? position.count;
  const groups =
    geometry.groups.length > 0 ? geometry.groups : [{ start: 0, count: corners, materialIndex: 0 }];
  const place = mesh.matrixWorld;
  const turn = new Matrix4().copy(place).invert().transpose();
  const point = new Vector3();
  for (const { start, count, materialIndex = 0 } of groups) {
    const color = colorOf(materials[materialIndex]);
    for (let i = start; i + 2 < Math.min(start + count, corners); i += 3) {
      const p: number[] = [];
      const n: number[] = [];
      for (const corner of [i, i + 1, i + 2]) {
        const at = index ? index.getX(corner) : corner;
        if (at >= position.count) throw new Refused("damaged");
        p.push(...point.fromBufferAttribute(position, at).applyMatrix4(place).toArray());
        if (normal) {
          n.push(...point.fromBufferAttribute(normal, at).transformDirection(turn).toArray());
        }
      }
      parts.add(color, p, n);
    }
  }
}

function colorOf(material: Material | undefined): Part["color"] {
  const color = (material as { color?: unknown } | undefined)?.color;
  // Without its .mtl an OBJ comes white, which is nobody's choice.
  if (!(color instanceof Color) || color.getHex() === 0xffffff) return GREY;
  return [color.r, color.g, color.b];
}
