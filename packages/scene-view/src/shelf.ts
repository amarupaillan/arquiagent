import { drawPattern, type Material } from "@arquiagent/scene-core";

import { INK } from "./ink.ts";
import type { Object3, Three } from "./three.ts";

/** Finishes as three.js materials. Each one is drawn once. */
export class MaterialShelf {
  private readonly made = new Map<string, Object3>();
  private readonly THREE: Three;
  private readonly renderer: Object3;
  private readonly size: number;

  constructor(THREE: Three, renderer: Object3, size: number) {
    this.THREE = THREE;
    this.renderer = renderer;
    this.size = size;
  }

  get(material: Material, state: "normal" | "removed"): Object3 {
    const key = `${material.key}|${state}`;
    const known = this.made.get(key);
    if (known !== undefined) return known;
    const made = state === "removed" ? this.removed() : this.draw(material);
    this.made.set(key, made);
    return made;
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
    };
    if (material.texture === undefined) {
      const color = new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
      return new THREE.MeshStandardMaterial({ ...base, color });
    }
    const image = drawPattern(material, this.size);
    const rough =
      image.roughness && this.texture(image.roughness, image.width, image.height, false);
    return new THREE.MeshStandardMaterial({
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
    for (const material of this.made.values()) {
      for (const map of [material.map, material.roughnessMap, material.normalMap]) map?.dispose();
      material.dispose();
    }
    this.made.clear();
  }
}
