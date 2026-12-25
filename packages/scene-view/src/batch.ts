import type { Object3, Three } from "./three.ts";

/** Objects moved to this layer are still there to be touched and measured, but not drawn. */
export const UNDRAWN = 1;

/** What is drawn of a piece: its surfaces and its edges. */
export interface Drawn {
  readonly mesh: Object3;
  readonly edges: Object3;
}

const ATTRIBUTES = [
  ["position", 3],
  ["normal", 3],
  ["uv", 2],
] as const;

interface Run {
  readonly mesh: Object3;
  readonly start: number;
  readonly count: number;
}

/**
 * Draws many still pieces as a few big ones, one per finish. A plan of hundreds of pieces of
 * equipment asked the screen for thousands of little drawings on every turn of the view. The pieces
 * themselves do not change: they are only left undrawn, and the joined copy is made again when what
 * is seen of them changes. Glass stays as it is, since it has to be drawn from the back to the front.
 */
export class Batch {
  private readonly THREE: Three;
  private readonly into: Object3;
  private made: Object3[] = [];
  private seen = "";

  constructor(THREE: Three, into: Object3) {
    this.THREE = THREE;
    this.into = into;
  }

  /** `true`: it was made again. */
  update(pieces: Iterable<Drawn>): boolean {
    const list = [...pieces];
    const now = list
      .map(
        ({ mesh, edges }) =>
          `${mesh.geometry.id}:${+mesh.visible}${+mesh.castShadow}${+edges.visible}:${edges.material.id}`,
      )
      .join();
    if (now === this.seen) return false;
    this.seen = now;
    this.clear();
    const surfaces = new Map<string, { material: Object3; like: Object3; runs: Run[] }>();
    const lines = new Map<number, { material: Object3; edges: Object3[] }>();
    for (const { mesh, edges } of list) {
      edges.layers.set(UNDRAWN);
      if (edges.visible) {
        const group = lines.get(edges.material.id);
        if (group) group.edges.push(edges);
        else lines.set(edges.material.id, { material: edges.material, edges: [edges] });
      }
      const materials: Object3[] = [mesh.material].flat();
      if (materials.some((material) => material.transparent)) {
        mesh.layers.set(0);
        continue;
      }
      mesh.layers.set(UNDRAWN);
      if (!mesh.visible) continue;
      for (const { start, count, materialIndex } of mesh.geometry.groups) {
        const material = materials[materialIndex ?? 0];
        const key = `${material.id} ${+mesh.castShadow}${+mesh.receiveShadow}`;
        let group = surfaces.get(key);
        if (!group) surfaces.set(key, (group = { material, like: mesh, runs: [] }));
        group.runs.push({ mesh, start, count });
      }
    }
    for (const { material, like, runs } of surfaces.values()) {
      const geometry = new this.THREE.BufferGeometry();
      for (const [name, size] of ATTRIBUTES) {
        const parts = runs.map(({ mesh, start, count }) =>
          mesh.geometry.getAttribute(name).array.subarray(start * size, (start + count) * size),
        );
        geometry.setAttribute(name, new this.THREE.BufferAttribute(joined(parts), size));
      }
      const mesh = new this.THREE.Mesh(geometry, material);
      mesh.castShadow = like.castShadow;
      mesh.receiveShadow = like.receiveShadow;
      this.add(mesh);
    }
    for (const { material, edges } of lines.values()) {
      const geometry = new this.THREE.BufferGeometry();
      const parts = edges.map((one) => one.geometry.getAttribute("position").array);
      geometry.setAttribute("position", new this.THREE.BufferAttribute(joined(parts), 3));
      this.add(new this.THREE.LineSegments(geometry, material));
    }
    return true;
  }

  private add(object: Object3): void {
    this.into.add(object);
    this.made.push(object);
  }

  /** Takes the joined copy away. The finishes belong to the pieces: they are not freed here. */
  clear(): void {
    for (const object of this.made) {
      object.removeFromParent();
      object.geometry.dispose();
    }
    this.made = [];
  }
}

function joined(parts: readonly Float32Array[]): Float32Array {
  const all = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}
