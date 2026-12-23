import type { PlanDoc } from "@arquiagent/plan-contract";
import {
  finishMaterial,
  type LibraryModel,
  type Material,
  type ModelBounds,
  type PlacedModel,
  placeModels,
  type SceneDoc,
  type Solid,
} from "@arquiagent/scene-core";

import type { Object3 } from "./three.ts";

/** Which 3D file each product of the library has, by the id of the product. */
export type Models = ReadonlyMap<string, LibraryModel>;

/** A file that is already here, and the piece of the plan it stands in for. */
export interface Standing extends PlacedModel {
  readonly bounds: ModelBounds;
  /** The file as it came. Whoever draws it makes a copy. */
  readonly file: Object3;
}

/**
 * The 3D files of the library. Each one is asked for once, and only when a piece needs it. While it
 * comes, and for good if it cannot be opened, the piece keeps its drawn shape.
 */
export class Stock {
  private models: Models = new Map();
  private readonly files = new Map<string, Object3 | null>();
  private readonly load: (url: string) => Promise<Object3>;
  private readonly onArrive: () => void;
  /** What is still on its way. */
  private readonly coming = new Map<string, Promise<void>>();
  /** The files the last plan needs. */
  private needed = new Set<string>();
  private gone = false;

  constructor(onArrive: () => void, load: (url: string) => Promise<Object3> = openGlb) {
    this.onArrive = onArrive;
    this.load = load;
  }

  /** `false`: they are the ones it already had. */
  use(models: Models): boolean {
    if (models === this.models) return false;
    this.models = models;
    return true;
  }

  /** The pieces of a plan that can be shown with their file right now. */
  stand(plan: Pick<PlanDoc, "equipment">, solids: readonly Solid[]): Standing[] {
    this.needed = new Set();
    if (this.models.size === 0) return [];
    const bounds = new Map([...this.models.values()].map((model) => [model.url, model.bounds]));
    return placeModels(plan, solids, this.models).flatMap((placed) => {
      this.needed.add(placed.url);
      const file = this.fileOf(placed.url);
      const size = bounds.get(placed.url);
      return file && size ? [{ ...placed, file, bounds: size }] : [];
    });
  }

  /** Waits for what the plan needs. `false`: a piece stays with its drawn shape. */
  async settled(): Promise<boolean> {
    while (this.coming.size > 0) await Promise.all(this.coming.values());
    return [...this.needed].every((url) => this.files.get(url));
  }

  private fileOf(url: string): Object3 | null {
    const known = this.files.get(url);
    if (known !== undefined) return known;
    this.files.set(url, null);
    const load = this.load(url).then(
      (file) => {
        this.coming.delete(url);
        if (this.gone) return discard(file);
        this.files.set(url, file);
        this.onArrive();
      },
      () => void this.coming.delete(url),
    );
    this.coming.set(url, load);
    return null;
  }

  dispose(): void {
    this.gone = true;
    for (const file of this.files.values()) if (file) discard(file);
    this.files.clear();
  }
}

async function openGlb(url: string): Promise<Object3> {
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  return (await new GLTFLoader().loadAsync(url)).scene;
}

/**
 * The finish chosen for a whole piece, to paint its file with it. A file has no parts nor sizes we
 * know of, so it takes the colour and the shine, and none of the drawing.
 */
export class Paints {
  private readonly made = new Map<string, Object3>();
  private readonly get: (material: Material) => Object3;

  constructor(get: (material: Material) => Object3) {
    this.get = get;
  }

  of(scene: Pick<SceneDoc, "materials">, entity: string): Object3 | undefined {
    const finish = Object.hasOwn(scene.materials, entity) ? scene.materials[entity] : undefined;
    const material = finish && finishMaterial(finish);
    if (!material) return undefined;
    const known = this.made.get(material.key);
    if (known) return known;
    const paint = this.get(material).clone();
    for (const map of MAPS) if (paint[map]) paint[map] = null;
    paint.color.setRGB(...material.color, "srgb");
    paint.roughness = material.roughness;
    paint.metalness = material.metalness;
    this.made.set(material.key, paint);
    return paint;
  }

  dispose(): void {
    for (const paint of this.made.values()) paint.dispose();
    this.made.clear();
  }
}
const MAPS = ["map", "normalMap", "bumpMap", "roughnessMap", "metalnessMap", "aoMap"] as const;

/** A copy in its place. It shares shapes and finishes with the file: only the stock frees them. */
export function placedCopy(
  { file, matrix, entity }: Standing,
  paint?: Object3,
  solid = false,
): Object3 {
  const copy = file.clone(true);
  copy.traverse((part: Object3) => {
    // A file can bring its own lamps and cameras: the light of the room is ours.
    if (part.isLight) part.visible = false;
    if (!part.isMesh) return;
    part.castShadow = paint === undefined || solid;
    part.receiveShadow = true;
    // The glass of a door stays glass, as it does in what we draw.
    if (paint !== undefined && !(solid && isGlass(part.material))) part.material = paint;
  });
  copy.name = entity;
  copy.matrixAutoUpdate = false;
  // The file can come with a place of its own at the top: ours goes before it, not instead.
  const own = file.matrix.clone();
  copy.matrix.fromArray(matrix).multiply(own);
  copy.updateMatrixWorld(true);
  return copy;
}

const isGlass = (material: Object3): boolean =>
  [material].flat().some((one: Object3) => one.transparent || (one.transmission ?? 0) > 0);

function discard(file: Object3): void {
  file.traverse((part: Object3) => {
    if (!part.isMesh) return;
    part.geometry.dispose();
    for (const material of [part.material].flat()) {
      for (const value of Object.values(material)) {
        if ((value as { isTexture?: boolean } | null)?.isTexture) {
          (value as { dispose(): void }).dispose();
        }
      }
      material.dispose();
    }
  });
}
