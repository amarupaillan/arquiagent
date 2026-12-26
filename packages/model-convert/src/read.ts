import { DOMParser } from "@xmldom/xmldom";
import {
  type BufferGeometry,
  Color,
  Group,
  Loader,
  LoadingManager,
  type Material,
  Matrix4,
  Mesh,
  type Object3D,
  ShapeUtils,
  Texture,
  Vector2,
  Vector3,
} from "three";
import { ColladaLoader } from "three/examples/jsm/loaders/ColladaLoader.js";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { TDSLoader } from "three/examples/jsm/loaders/TDSLoader.js";

import { type Part, Parts, Refused } from "./glb.ts";
import { packGltf } from "./gltf.ts";
import type { Format, Size } from "./limits.ts";
import { readParts } from "./parts.ts";
import { readStep, type Take } from "./step.ts";

const GREY: Part["color"] = [0.72, 0.73, 0.75];
/** Z up to Y up. What looked to -Y, the usual front of a drawing, looks to +Z, the front of glTF. */
const Z_UP = new Matrix4().makeRotationX(-Math.PI / 2);

/** X up to Y up, with the front where it was. */
const X_UP = new Matrix4().makeRotationZ(Math.PI / 2);

/** Metres and Y up when the file says its units. Those that never do keep the numbers they had. */
export async function toGlb(bytes: Uint8Array, format: Format, like?: Size): Promise<Uint8Array> {
  const parts = new Parts();
  const take: Take = (color, position, normal) =>
    parts.add(color ?? GREY, position.flatMap(upright), normal.flatMap(upright));
  if (format === "gltf") return packGltf(bytes);
  if (format === "step" || format === "iges" || format === "parts") {
    await (format === "parts" ? readParts(bytes, take) : readStep(bytes, format, take));
    return parts.toGlb();
  }
  const root = READERS[format](bytes, like);
  root.updateMatrixWorld(true);
  root.traverse((node) => {
    if ((node as Mesh).isMesh) addMesh(parts, node as Mesh);
  });
  return parts.toGlb();
}

const READERS: Record<
  "fbx" | "dae" | "obj" | "stl" | "3ds",
  (bytes: Uint8Array, like: Size | undefined) => Object3D
> = {
  fbx: readFbx,
  dae: readDae,
  obj: (bytes, like) =>
    standing(new OBJLoader().parse(inTriangles(new TextDecoder().decode(bytes))), "y", like),
  // The custom of machine shops and of 3D Studio is Z up.
  stl: (bytes, like) => standing(new Mesh(new STLLoader().parse(bufferOf(bytes))), "z", like),
  "3ds": (bytes, like) => {
    blankPage();
    return standing(new TDSLoader(noPictures()).parse(bufferOf(bytes), ""), "z", like);
  },
};

const upright = ([x, y, z]: readonly [number, number, number]): number[] => [x, z, -y];

/** Pictures are not used, and nothing may be opened for them: every one is a blank. */
class NoPictures extends Loader<Texture> {
  override load(): Texture {
    return new Texture();
  }
}

const noPictures = (): LoadingManager => new LoadingManager().addHandler(/./, new NoPictures());
/** Collada and 3DS do not ask the manager: they make a picture of a page. This one never opens. */
function blankPage(): void {
  const picture = { addEventListener: () => undefined, removeEventListener: () => undefined };
  Object.assign(globalThis, { document: { createElementNS: () => ({ ...picture }) } });
}
const bufferOf = (bytes: Uint8Array): ArrayBuffer => new Uint8Array(bytes).buffer;

/** Collada says its units and which way is up. The loader heeds both, but for X up. */
function readDae(bytes: Uint8Array): Object3D {
  // Node has no reader of XML. This one opens nothing outside, and stops at the first mistake.
  Object.assign(globalThis, { DOMParser });
  blankPage();
  const said = new TextDecoder().decode(bytes);
  // The loader stops if this is missing, and it is only the units and the way up.
  const text = /<asset[\s/>]/.test(said) ? said : said.replace(/<COLLADA[^>]*>/, "$&<asset/>");
  const read = new ColladaLoader(noPictures()).parse(text, "");
  if (!read) throw new Refused("damaged");
  const root = new Group().add(read.scene);
  if (/<up_axis>\s*X_UP\s*</.test(text)) root.applyMatrix4(X_UP);
  return root;
}

function readFbx(bytes: Uint8Array) {
  // With Z up the loader sets the turn of the root. If that is a group of the file, it wipes the
  // turn the group had. The matrix still has it, and only this warning says that it happened.
  let isTurned = false;
  const { warn } = console;
  console.warn = (text: unknown) => void (isTurned ||= String(text).includes("Z-UP"));
  const found = new FBXLoader(noPictures()).parse(bufferOf(bytes), "");
  console.warn = warn;
  found.matrixAutoUpdate = false;
  const root = new Group().add(found);
  root.userData = found.userData;
  if (isTurned) root.applyMatrix4(Z_UP);
  // FBX counts in centimetres, times the factor the file gives.
  const factor = Number(root.userData["unitScaleFactor"] ?? 1);
  root.scale.multiplyScalar((Number.isFinite(factor) && factor > 0 ? factor : 1) / 100);
  return root;
}

/** Puts it on its feet when the file does not say which way is up. */
function standing(root: Object3D, custom: "y" | "z", like: Size | undefined): Object3D {
  root.updateMatrixWorld(true);
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = min.clone().negate();
  root.traverse((node) => {
    const { geometry } = node as Partial<Mesh>;
    geometry?.computeBoundingBox();
    if (!geometry?.boundingBox) return;
    const box = geometry.boundingBox.clone().applyMatrix4(node.matrixWorld);
    min.min(box.min);
    max.max(box.max);
  });
  const { x, y, z } = max.sub(min);
  const [asY, asZ] = [
    [x, y, z],
    [x, z, y],
  ] as const;
  // Only a product whose size fits the other way, and not at all the usual one, goes against the
  // custom: equipment is close to a cube, and turning over a good one is worse.
  const [usual, other] = custom === "y" ? [asY, asZ] : [asZ, asY];
  const isOdd = like && misfit(other, like) < 0.06 && misfit(usual, like) > 0.25;
  if ((custom === "z") !== Boolean(isOdd)) root.applyMatrix4(Z_UP);
  return root;
}

/** More corners than this in one face is not a drawing. */
const MAX_CORNERS = 2000;

/**
 * The loader opens every face like a fan, and that fills the notch of an L. Faces that are not
 * convex are written again as triangles; the rest stay as they came.
 */
function inTriangles(text: string): string {
  const points: Vector3[] = [];
  return text
    .replaceAll("\r\n", "\n")
    .replaceAll("\\\n", "")
    .replace(/^[ \t]*(v|f)[ \t]+(.*)$/gm, (line: string, kind: string, rest: string) => {
      const words = rest.trim().split(/\s+/);
      if (kind === "v") {
        points.push(new Vector3(Number(words[0]), Number(words[1]), Number(words[2])));
        return line;
      }
      if (words.length < 4) return line;
      if (words.length > MAX_CORNERS) throw new Refused("too_heavy");
      const loop = words.map((word) => {
        const at = Number.parseInt(word, 10);
        return points[at < 0 ? points.length + at : at - 1];
      });
      if (!loop.every((point) => point !== undefined)) return line;
      const flat = flatten(loop);
      if (!flat) return line;
      return ShapeUtils.triangulateShape(flat, [])
        .map((corners) => `f ${corners.map((corner) => words[corner]).join(" ")}`)
        .join("\n");
    });
}

/** The face seen from its front. null: convex or without area, and a fan is right. */
function flatten(loop: readonly Vector3[]): Vector2[] | null {
  const next = (i: number, by = 1): Vector3 => loop[(i + by) % loop.length]!;
  const front = new Vector3();
  for (const [i, a] of loop.entries()) front.add(new Vector3().crossVectors(a, next(i)));
  if (front.lengthSq() === 0) return null;
  front.normalize();
  const turns = loop.map((a, i) => {
    const [b, c] = [next(i), next(i, 2)];
    const turn = b.clone().sub(a).cross(c.clone().sub(b)).dot(front);
    return turn / (a.distanceTo(b) * b.distanceTo(c) || 1);
  });
  if (turns.every((turn) => turn > -1e-6)) return null;
  const across = Math.abs(front.x) < 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
  across.cross(front).normalize();
  const up = new Vector3().crossVectors(front, across);
  const from = loop[0]!;
  return loop.map((point) => {
    const away = point.clone().sub(from);
    return new Vector2(away.dot(across), away.dot(up));
  });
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
  // A mirrored part comes inside out: its corners go the other way round.
  const order = place.determinant() < 0 ? [0, 2, 1] : [0, 1, 2];
  const turn = new Matrix4().copy(place).invert().transpose();
  const point = new Vector3();
  for (const { start, count, materialIndex = 0 } of groups) {
    const color = colorOf(materials[materialIndex]);
    for (let i = start; i + 2 < Math.min(start + count, corners); i += 3) {
      const p: number[] = [];
      const n: number[] = [];
      for (const corner of order.map((k) => i + k)) {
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
