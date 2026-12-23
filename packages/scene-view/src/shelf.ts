import { drawPattern, type Material } from "@arquiagent/scene-core";

import { INK } from "./ink.ts";
import type { Object3, Three } from "./three.ts";

/** Finishes with a drawing that are kept. In the studio each one takes 16 MB of the graphics card. */
const MOST = 24;
/** No drawing shows anything under half a millimetre, and a small one does not need all the pixels. */
const FINEST_MM = 0.5;

/**
 * Finishes as three.js materials. Each one is drawn once, by its `key`.
 *
 * The colour and the tiles are free, so trying them out makes one material after another. Past
 * `MOST`, the one that has gone longest without being asked for or drawn is let go. Whoever still
 * wears it does not notice: `dispose` in three.js only empties the graphics card, and if the
 * material is drawn again its pictures go up again from memory. It then comes back to the shelf by
 * itself, so that `dispose` of the shelf reaches it too.
 */
export class MaterialShelf {
  /** From the one used longest ago to the last one. */
  private readonly made = new Map<string, Object3>();
  /** Let go and drawn again when another one already had its place. */
  private readonly strays = new Set<Object3>();
  private closed = false;
  private readonly THREE: Three;
  private readonly renderer: Object3;
  private readonly size: number;

  constructor(THREE: Three, renderer: Object3, size: number) {
    this.THREE = THREE;
    this.renderer = renderer;
    this.size = size;
  }

  get(material: Material, state: "normal" | "removed"): Object3 {
    // What is taken away looks the same whatever it was made of.
    const key = state === "removed" ? "|removed" : material.key;
    const known = this.made.get(key);
    if (known !== undefined) {
      this.touch(key, known);
      return known;
    }
    const made = state === "removed" ? this.removed() : this.draw(material);
    made.name = key;
    this.made.set(key, made);
    if (made.map) {
      made.onBeforeRender = () => this.touch(key, made);
      this.letGo();
    }
    return made;
  }

  /** Puts it last in the queue to be let go. */
  private touch(key: string, material: Object3): void {
    if (this.closed) return;
    const there = this.made.get(key);
    if (there !== undefined && there !== material) {
      this.strays.add(material);
      return;
    }
    this.strays.delete(material);
    this.made.delete(key);
    this.made.set(key, material);
  }

  private letGo(): void {
    // The strays are the first to go: nobody can ask for them any more.
    for (const stray of this.strays) free(stray);
    this.strays.clear();
    let drawn = 0;
    for (const material of this.made.values()) if (material.map) drawn += 1;
    for (const [key, material] of this.made) {
      if (drawn <= MOST) return;
      if (!material.map) continue;
      this.made.delete(key);
      free(material);
      drawn -= 1;
    }
  }

  private removed(): Object3 {
    return new this.THREE.MeshStandardMaterial({
      color: INK.removed,
      roughness: 0.9,
      transparent: true,
      opacity: 0.4,
    });
  }

  private draw(material: Material): Object3 {
    const { THREE } = this;
    const [r, g, b] = material.color;
    const base = {
      metalness: material.metalness,
      roughness: material.roughness,
      ...(material.opacity !== undefined && material.opacity < 1
        ? { transparent: true, opacity: material.opacity, depthWrite: false }
        : {}),
      ...layersOf(material),
    };
    // The physical one costs more to draw: only for what has something the other cannot do.
    const Kind = isPhysical(material) ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
    if (material.texture === undefined) {
      const color = new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
      return new Kind({ ...base, color });
    }
    const { w, h } = material.texture.tile_mm;
    const image = drawPattern(material, Math.min(this.size, Math.max(w, h) / FINEST_MM));
    const rough =
      image.roughness && this.texture(image.roughness, image.width, image.height, false);
    return new Kind({
      ...base,
      map: this.texture(image.color, image.width, image.height, true),
      ...(rough ? { roughnessMap: rough, metalnessMap: rough, roughness: 1, metalness: 1 } : {}),
      ...(image.normal
        ? { normalMap: this.texture(image.normal, image.width, image.height, false) }
        : {}),
    });
  }

  private texture(data: Uint8ClampedArray, w: number, h: number, colour: boolean): Object3 {
    const { THREE } = this;
    // Row 0 of the drawing is its top, and a data texture ignores `flipY`: turn the rows here.
    const rows = new Uint8Array(data.length);
    for (let y = 0; y < h; y += 1) {
      rows.set(data.subarray(y * w * 4, (y + 1) * w * 4), (h - 1 - y) * w * 4);
    }
    const texture = new THREE.DataTexture(rows, w, h, THREE.RGBAFormat);
    if (colour) texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    texture.needsUpdate = true;
    return texture;
  }

  dispose(): void {
    this.closed = true;
    for (const material of [...this.made.values(), ...this.strays]) free(material);
    this.made.clear();
    this.strays.clear();
  }
}

function free(material: Object3): void {
  for (const map of [material.map, material.roughnessMap, material.normalMap]) map?.dispose();
  material.dispose();
}

const isPhysical = (material: Material): boolean =>
  (material.clearcoat ?? 0) > 0 || (material.anisotropy ?? 0) > 0;

/** What `MeshPhysicalMaterial` adds, for the finishes that have it. */
export function layersOf(material: Material): Record<string, number> {
  const { clearcoat, clearcoat_roughness, anisotropy } = material;
  return {
    ...(clearcoat ? { clearcoat, clearcoatRoughness: clearcoat_roughness ?? 0 } : {}),
    // three.js spreads the shine along this direction, from u: the scratches go along u, and the
    // light opens across them.
    ...(anisotropy ? { anisotropy, anisotropyRotation: Math.PI / 2 } : {}),
  };
}
