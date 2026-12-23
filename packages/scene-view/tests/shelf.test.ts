import { finishMaterial, type Material, MATERIALS } from "@arquiagent/scene-core";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import { RealMaterials } from "../src/real-materials.ts";
import { MaterialShelf } from "../src/shelf.ts";

const renderer = { capabilities: { getMaxAnisotropy: () => 4 } };
const shelf = () => new MaterialShelf(THREE, renderer, 16);
const real = () =>
  new RealMaterials(renderer as unknown as THREE.WebGLRenderer, "/estudio", 16, () => undefined);
const grey = (i: number): Material =>
  finishMaterial({
    material: "ceramica",
    color: `#${(0x404040 + i).toString(16)}`,
  }) as Material;
/** What three.js does with each material when it draws a piece that wears it. */
const drawn = (material: THREE.Material): void =>
  (material.onBeforeRender as unknown as () => void)();

describe("MaterialShelf", () => {
  it("makes one material for each look", () => {
    const own = shelf();
    const tile = (w: number) =>
      own.get(finishMaterial({ material: "porcelanato", tile: { w, h: 200 } })!, "normal");
    expect(tile(200)).toBe(tile(200));
    expect(tile(200)).not.toBe(tile(300));
    expect(own.get(grey(1), "removed")).toBe(own.get(grey(2), "removed"));
  });

  it("uses the physical material only where it shows", () => {
    const own = shelf();
    const epoxy = own.get(MATERIALS.epoxico!, "normal");
    expect(epoxy).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect(epoxy.clearcoat).toBeGreaterThan(0);
    const steel = own.get(MATERIALS["acero-inox-304"]!, "normal");
    expect(steel.anisotropy).toBeGreaterThan(0);
    expect(steel.anisotropyRotation).toBeCloseTo(Math.PI / 2);
    expect(own.get(MATERIALS.pintura!, "normal")).not.toBeInstanceOf(THREE.MeshPhysicalMaterial);
    const glass = own.get(MATERIALS.vidrio!, "normal");
    expect([glass.transparent, glass.opacity]).toEqual([true, 0.22]);
  });

  it("lets go of what is no longer used, and keeps what is drawn", () => {
    const own = shelf();
    const worn = own.get(grey(0), "normal");
    const idle = own.get(grey(1), "normal");
    const gone = vi.fn();
    const kept = vi.fn();
    idle.addEventListener("dispose", gone);
    idle.map.addEventListener("dispose", gone);
    worn.addEventListener("dispose", kept);
    for (let i = 2; i < 40; i += 1) {
      drawn(worn);
      own.get(grey(i), "normal");
    }
    expect(gone).toHaveBeenCalledTimes(2);
    expect(kept).not.toHaveBeenCalled();
    expect(own.get(grey(0), "normal")).toBe(worn);
  });

  it("takes back what was let go and is drawn again", () => {
    const own = shelf();
    const [first, second] = [own.get(grey(0), "normal"), own.get(grey(1), "normal")];
    for (let i = 2; i < 40; i += 1) own.get(grey(i), "normal");
    // Nobody had asked for the first one again; the second already has another in its place.
    drawn(first);
    expect(own.get(grey(0), "normal")).toBe(first);
    const again = own.get(grey(1), "normal");
    expect(again).not.toBe(second);
    drawn(second);
    const freed = [first, second, again].map((m) => {
      const spy = vi.fn();
      m.addEventListener("dispose", spy);
      return spy;
    });
    own.dispose();
    for (const spy of freed) expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe("RealMaterials", () => {
  it("photographs plain steel and wood, and draws them when something was chosen", () => {
    const load = vi
      .spyOn(THREE.TextureLoader.prototype, "load")
      .mockImplementation(() => new THREE.Texture());
    const own = real();
    for (const id of ["acero-inox-304", "acero-negro", "roble", "nogal"]) {
      load.mockClear();
      const made = own.get(MATERIALS[id]!) as THREE.MeshStandardMaterial;
      expect(load).toHaveBeenCalledTimes(3);
      expect(made.metalness).toBe(id.startsWith("acero") ? 1 : 0);
    }
    load.mockClear();
    own.get(finishMaterial({ material: "roble", tile: { w: 150, h: 900 } })!);
    own.get(MATERIALS.cobre!);
    expect(load).not.toHaveBeenCalled();
    load.mockRestore();
  });

  it("does not let the photo take frosted glass for clear glass", () => {
    const own = real();
    const clear = own.get(MATERIALS.vidrio!);
    expect(clear.transparent).toBe(true);
    for (const id of ["vidrio-esmerilado", "vidrio-templado-gris", "acrilico"]) {
      const made = own.get(MATERIALS[id]!) as THREE.MeshPhysicalMaterial;
      expect(made.transparent).toBe(false);
      expect(made.transmission).toBeGreaterThan(0.9);
    }
  });
});
