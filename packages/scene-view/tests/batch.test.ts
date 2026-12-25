import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { Batch, UNDRAWN } from "../src/batch.ts";

const wood = new THREE.MeshStandardMaterial();
const steel = new THREE.MeshStandardMaterial();
const glass = new THREE.MeshStandardMaterial({ transparent: true });
const line = new THREE.LineBasicMaterial();

/** A box at `x` with one finish for its first face and another for the rest. */
function piece(x: number, first: THREE.Material, others: THREE.Material) {
  const geometry = new THREE.BoxGeometry().toNonIndexed().translate(x, 0, 0);
  geometry.clearGroups();
  geometry.addGroup(0, 6, 0);
  geometry.addGroup(6, 30, 1);
  const mesh = new THREE.Mesh(geometry, [first, others]);
  mesh.castShadow = true;
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), line);
  return { mesh, edges };
}

describe("Batch", () => {
  it("draws one thing per finish and keeps the pieces to be touched", () => {
    const into = new THREE.Group();
    const pieces = [piece(0, wood, steel), piece(3, steel, wood)];
    new Batch(THREE, into).update(pieces);

    const meshes = into.children.filter((o) => (o as THREE.Mesh).isMesh) as THREE.Mesh[];
    expect(meshes.map((m) => [m.material, m.geometry.getAttribute("position").count])).toEqual([
      [wood, 36],
      [steel, 36],
    ]);
    expect(into.children).toHaveLength(3);

    const ray = new THREE.Raycaster(new THREE.Vector3(3, 0, 5), new THREE.Vector3(0, 0, -1));
    ray.layers.enable(UNDRAWN);
    const camera = new THREE.PerspectiveCamera();
    expect(pieces[1]!.mesh.layers.test(camera.layers)).toBe(false);
    expect(ray.intersectObjects(pieces.map((p) => p.mesh))[0]?.object).toBe(pieces[1]!.mesh);
  });

  it("is made again only when what is seen changes", () => {
    const into = new THREE.Group();
    const batch = new Batch(THREE, into);
    const pieces = [piece(0, wood, wood), piece(3, wood, wood)];
    expect(batch.update(pieces)).toBe(true);
    expect(batch.update(pieces)).toBe(false);

    pieces[0]!.mesh.visible = pieces[0]!.edges.visible = false;
    expect(batch.update(pieces)).toBe(true);
    const [mesh, edges] = into.children as [THREE.Mesh, THREE.LineSegments];
    expect(into.children).toHaveLength(2);
    expect(mesh.geometry.getAttribute("position").count).toBe(36);
    expect(edges.geometry.getAttribute("position").count).toBe(24);

    batch.clear();
    expect(into.children).toHaveLength(0);
  });

  it("leaves glass to be drawn by itself", () => {
    const into = new THREE.Group();
    const pane = piece(0, glass, glass);
    new Batch(THREE, into).update([pane]);
    expect(pane.mesh.layers.test(new THREE.PerspectiveCamera().layers)).toBe(true);
    expect(into.children.filter((o) => (o as THREE.Mesh).isMesh)).toHaveLength(0);
  });
});
