// Loads ../out/scene.glb (written by the generator) and lists parts by their stable ids.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const GLB_URL = "../out/scene.glb";
const CEILING_NAME = "ceiling_01";
const statusEl = document.getElementById("status");
const partsEl = document.getElementById("parts");
const toggle = document.getElementById("toggle-ceiling");

function setStatus(text, state) {
  statusEl.textContent = text;
  document.body.dataset.status = state;
}

const stage = document.getElementById("stage");
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
stage.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xeef1f5);
const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 100);
const controls = new OrbitControls(camera, renderer.domElement);
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a94a6, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(4, 8, 6);
scene.add(sun);

function resize() {
  const { clientWidth: w, clientHeight: h } = stage;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener("resize", resize);
resize();
renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
});

const byName = new Map();
new GLTFLoader().load(
  GLB_URL,
  (gltf) => {
    scene.add(gltf.scene);
    const box = new THREE.Box3().setFromObject(gltf.scene);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    controls.target.copy(center);
    camera.position.set(center.x + size.x, center.y + size.y * 1.2, center.z + size.z * 1.6);
    controls.update();

    gltf.scene.traverse((obj) => {
      if (obj.isMesh) {
        byName.set(obj.name, obj);
        const li = document.createElement("li");
        li.textContent = obj.name;
        partsEl.appendChild(li);
      }
    });
    setStatus(`GLB cargado: ${byName.size} partes`, `loaded:${byName.size}`);
  },
  undefined,
  (err) => setStatus(`Error al cargar: ${err}`, "error"),
);

toggle.addEventListener("change", () => {
  const ceiling = byName.get(CEILING_NAME);
  if (ceiling) ceiling.visible = toggle.checked;
});
