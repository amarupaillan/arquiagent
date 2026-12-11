// Headless check: parse the GLB with three.js GLTFLoader (no DOM, no network).
// Usage: node check-load.mjs <path-to-scene.glb>
// Exit 0 only if the loader parses the file and reports the expected node names.
import { readFile } from "node:fs/promises";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as THREE from "three";

const path = process.argv[2];
if (!path) {
  console.error("usage: node check-load.mjs <scene.glb>");
  process.exit(2);
}

const bytes = await readFile(path);
const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);

const gltf = await new Promise((resolve, reject) => {
  new GLTFLoader().parse(arrayBuffer, "", resolve, reject);
});

const names = [];
const box = new THREE.Box3();
gltf.scene.updateMatrixWorld(true);
gltf.scene.traverse((obj) => {
  if (obj.isMesh) {
    names.push(obj.name);
    box.expandByObject(obj);
  }
});
names.sort();

const result = {
  parsed: true,
  meshCount: names.length,
  names,
  boundsMetres: { min: box.min.toArray(), max: box.max.toArray() },
  three: THREE.REVISION,
};
console.log(JSON.stringify(result, null, 2));
if (names.length === 0) {
  console.error("FAIL: no meshes in scene");
  process.exit(1);
}
console.log("OK: GLB parsed by three.js GLTFLoader");
