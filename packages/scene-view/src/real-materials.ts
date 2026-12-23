import type { Material } from "@arquiagent/scene-core";
import * as THREE from "three";

import { layersOf, MaterialShelf } from "./shelf.ts";

/** Photographs of a surface, by the finish they stand for. Sources and licences: LICENCIAS.md, beside them. */
interface Photographed {
  readonly file: string;
  /** Real size of the photograph, mm. */
  readonly size: number;
  /** The photograph of the steel is dull: how much more light the real one gives back. */
  readonly gain?: number;
  readonly metal?: boolean;
  readonly roughness?: number;
  readonly relief?: number;
}

/** By `key`: with a colour or tiles of its own, a wood is drawn, because the photograph has neither. */
const PHOTOGRAPHED: Readonly<Record<string, Photographed>> = {
  roble: { file: "roble", size: 1830 },
  nogal: { file: "nogal", size: 1800 },
  "acero-inox-304": {
    file: "acero",
    size: 900,
    metal: true,
    gain: 1.95,
    roughness: 0.62,
    relief: 0.3,
  },
  "acero-negro": {
    file: "acero",
    size: 900,
    metal: true,
    gain: 0.35,
    roughness: 0.75,
    relief: 0.3,
  },
};

/**
 * The finishes of the plan as real surfaces: photographed wood and steel, and the drawings of
 * scene-core for tiles, whose size and joints have to be the ones that were chosen.
 */
export class RealMaterials {
  private readonly drawn: MaterialShelf;
  private readonly made = new Map<string, THREE.Material>();
  private readonly loader = new THREE.TextureLoader();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly base: string;
  private readonly onLoad: () => void;

  constructor(renderer: THREE.WebGLRenderer, base: string, size: number, onLoad: () => void) {
    this.renderer = renderer;
    this.base = base;
    this.onLoad = onLoad;
    this.drawn = new MaterialShelf(THREE, renderer, size);
  }

  get(material: Material): THREE.Material {
    const known = this.made.get(material.key);
    if (known !== undefined) return known;
    const made = this.make(material);
    // What is drawn stays on its own shelf, which lets go of what is no longer used.
    if (made === undefined) return this.drawn.get(material, "normal") as THREE.Material;
    made.name = material.key;
    this.made.set(material.key, made);
    return made;
  }

  /** Taps and handles: no finish of the plan names them. */
  chrome(): THREE.Material {
    const known = this.made.get("chrome");
    if (known !== undefined) return known;
    const made = new THREE.MeshStandardMaterial({ color: 0xd9dadb, metalness: 1, roughness: 0.12 });
    this.made.set("chrome", made);
    return made;
  }

  private make(material: Material): THREE.Material | undefined {
    if (material.transmission !== undefined) {
      // Frosted, tinted or acrylic: not `transparent`, or the photo would take it for clear glass.
      const [r, g, b] = material.color;
      return new THREE.MeshPhysicalMaterial({
        color: new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace),
        roughness: material.roughness,
        metalness: 0,
        transmission: material.transmission,
        ior: material.ior ?? 1.5,
      });
    }
    if (material.group === "glass") {
      return new THREE.MeshPhysicalMaterial({
        color: 0xf4f8f7,
        roughness: 0.02,
        metalness: 0,
        transparent: true,
        opacity: 0.12,
        depthWrite: false,
      });
    }
    const real = Object.hasOwn(PHOTOGRAPHED, material.key) ? PHOTOGRAPHED[material.key] : undefined;
    if (real === undefined || material.texture === undefined) return undefined;
    const { w, h } = material.texture.tile_mm;
    const map = (what: string, colour: boolean): THREE.Texture => {
      const texture = this.loader.load(`${this.base}/${real.file}-${what}.jpg`, this.onLoad);
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      // The uv of a finish counts repeats of its drawing; the photograph has another size.
      texture.repeat.set(w / real.size, h / real.size);
      texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      if (colour) texture.colorSpace = THREE.SRGBColorSpace;
      return texture;
    };
    const relief = real.relief ?? 1;
    const layers = layersOf(material);
    const Kind =
      Object.keys(layers).length > 0 ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
    return new Kind({
      ...layers,
      color: new THREE.Color().setScalar(real.gain ?? 1),
      map: map("color", true),
      roughnessMap: map("rugosidad", false),
      normalMap: map("normal", false),
      normalScale: new THREE.Vector2(relief, relief),
      roughness: real.roughness ?? 1,
      metalness: real.metal ? 1 : 0,
    });
  }

  dispose(): void {
    for (const material of this.made.values()) {
      if (material instanceof THREE.MeshStandardMaterial) {
        for (const map of [material.map, material.roughnessMap, material.normalMap]) map?.dispose();
      }
      material.dispose();
    }
    this.made.clear();
    this.drawn.dispose();
  }
}
