import { type PlanDoc, readPlan } from "@arquiagent/plan-contract";
import { applySceneOps, emptyScene, type SceneDoc, spacesOf } from "@arquiagent/scene-core";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";

import { type BundleOptions, packBundle, sceneBundle } from "../src/bundle.ts";
import { encodeGlb } from "../src/glb.ts";

const load = (name: string): PlanDoc => {
  const url = new URL(`../../plan-contract/fixtures/${name}.json`, import.meta.url);
  const read = readPlan(JSON.parse(readFileSync(url, "utf8")));
  if (!read.ok) throw new Error(read.detail);
  return read.plan;
};
const plan = load("cocina-simple");
const options: BundleOptions = {
  camera: { position: { x: 1, y: 1.6, z: 3 }, target: { x: 4, y: 1, z: 1 }, lens: 24 },
  width: 640,
  height: 480,
  drawingPx: 256,
  photograph: (file) => Promise.resolve(new TextEncoder().encode(file)),
};

interface Gltf {
  meshes: {
    name: string;
    primitives: { material: number; attributes: Record<string, number> }[];
  }[];
  materials: { name: string }[];
  accessors: { count: number; bufferView: number; min?: number[]; max?: number[] }[];
  bufferViews: { byteOffset: number; byteLength: number }[];
  buffers: { byteLength: number }[];
}
const readGlb = (file: Uint8Array): { gltf: Gltf; body: Buffer; total: number } => {
  const data = Buffer.from(file);
  const json = data.readUInt32LE(12);
  const body = data.subarray(28 + json);
  expect(data.toString("latin1", 0, 4)).toBe("glTF");
  expect(data.readUInt32LE(20 + json)).toBe(body.length);
  return {
    gltf: JSON.parse(data.toString("utf8", 20, 20 + json)) as Gltf,
    body,
    total: data.readUInt32LE(8),
  };
};

type Bundle = Awaited<ReturnType<typeof sceneBundle>>;
const fileOf = ({ files }: Bundle, name: string) => files.find((f) => f.name === name)!.data;

describe("shapes in a GLB", () => {
  it("says the right lengths, limits and materials, also with an odd length of text", () => {
    for (const name of ["a", "ab", "abc", "ñandú"]) {
      const primitive = {
        material: name,
        position: new Float32Array([0, 0, 0, 1, 0, 0, 0, 2, -3]),
        normal: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
        uv: new Float32Array([0, 0, 1, 0, 0, 1]),
      };
      const empty = { ...primitive, position: new Float32Array(), uv: new Float32Array() };
      const file = encodeGlb([
        { name, primitives: [primitive] },
        { name: "nothing", primitives: [empty] },
      ]);
      const { gltf, body, total } = readGlb(file);
      expect(total).toBe(file.length);
      expect(file.length % 4).toBe(0);
      expect(gltf.buffers[0]!.byteLength).toBe(body.length);
      expect(gltf.meshes.map((m) => m.name)).toEqual([name]);
      expect(gltf.materials[gltf.meshes[0]!.primitives[0]!.material]!.name).toBe(name);
      expect(gltf.accessors[0]).toMatchObject({ count: 3, min: [0, 0, -3], max: [1, 2, 0] });
      expect(body.readFloatLE(gltf.bufferViews[0]!.byteOffset + 12)).toBe(1);
    }
  });
});

describe("the scene that goes to Blender", () => {
  let bundle: Bundle;
  beforeAll(async () => {
    bundle = await sceneBundle(plan, emptyScene("p"), options);
  }, 30_000);

  it("explains every material of its shapes, and brings every file it names", () => {
    const { gltf } = readGlb(fileOf(bundle, "scene.glb"));
    const { materials, models } = bundle.settings;
    expect(gltf.materials.length).toBeGreaterThan(5);
    for (const { name } of gltf.materials) expect(materials).toHaveProperty([name]);
    const names = new Set(bundle.files.map((f) => f.name));
    for (const surface of Object.values(materials)) {
      for (const file of [surface.color_file, surface.roughness_file, surface.normal_file]) {
        if (file !== undefined) expect(names).toContain(file);
      }
    }
    for (const { file } of models) expect(names).toContain(file);
  });

  it("only uses names and sizes the worker takes", () => {
    for (const { name } of bundle.files) {
      expect(name).toMatch(/^[A-Za-z0-9_~.-]+\.(glb|png|jpg)$/);
    }
    expect(bundle.settings).toMatchObject({ version: 1, width: 640, height: 480, samples: 1024 });
    expect(bundle.settings.camera).toEqual({ position: [1, 1.6, 3], target: [4, 1, 1], lens: 24 });
  });

  it("a finish with its own colour or tile makes names the worker takes", async () => {
    const [space] = spacesOf(plan);
    const finish = { material: "ceramica_blanca_30x60" };
    const put = applySceneOps(emptyScene("p"), [
      { op: "finish.set", target: `${space!.id}:walls`, finish },
    ]);
    if (!put.ok) throw new Error(put.message);
    const tiled = await sceneBundle(plan, put.scene, options);
    const names = new Set(tiled.files.map((f) => f.name));
    for (const name of names) expect(name).toMatch(/^[A-Za-z0-9_~.-]+\.(glb|png|jpg)$/);
    const drawn = Object.entries(tiled.settings.materials).filter(([key]) => key.includes("|"));
    expect(drawn).not.toHaveLength(0);
    for (const [, surface] of drawn) expect(names).toContain(surface.color_file);
  }, 30_000);

  it("a photo has no walk, and a video has every point with its second", async () => {
    expect(bundle.settings).not.toHaveProperty("walk");
    const points = [0, 2].map((at) => ({ at, ...options.camera }));
    const video = await sceneBundle(plan, emptyScene("p"), {
      ...options,
      walk: { fps: 24, points },
    });
    expect(video.settings.walk).toEqual({
      fps: 24,
      points: [0, 2].map((at) => ({ at, position: [1, 1.6, 3], target: [4, 1, 1], lens: 24 })),
    });
  }, 30_000);

  it("steel is the photograph of steel, as metal", () => {
    expect(bundle.settings.materials["acero-inox-304"]).toMatchObject({
      kind: "surface",
      metalness: 1,
      color_file: "acero-color.jpg",
      normal_file: "acero-normal.jpg",
    });
  });

  it("lights with supposed lamps and with the window when nobody put a lamp", () => {
    expect(bundle.settings.lamps.length).toBeGreaterThan(0);
    expect(bundle.settings.portals.length).toBeGreaterThan(0);
  });

  it("the lamps of the plan are the ones that light, with their tone, and the off ones do not", async () => {
    const at = { x: 1000, y: 1000 };
    const lit = async (lights: PlanDoc["lights"]) =>
      (await sceneBundle({ ...plan, lights }, emptyScene("p"), options)).settings;
    const warm = await lit({ l1: { id: "l1", kind: "panel", position: at, kelvin: 2700 } });
    const cold = await lit({ l1: { id: "l1", kind: "panel", position: at, kelvin: 6500 } });
    expect(warm.lamps).toHaveLength(1);
    const blue = ({ lamps }: typeof warm) => lamps[0]!.radiance[2] / lamps[0]!.radiance[0];
    expect(blue(warm)).toBeLessThan(blue(cold));
    const off = await lit({
      l1: { id: "l1", kind: "panel", position: at, kelvin: 4000, off: true },
    });
    expect(off.lamps).toEqual([]);
    expect(Object.values(off.materials).some((m) => m.kind === "glow")).toBe(false);
  }, 30_000);

  it("a product of the library goes as its own file, once, instead of the drawn piece", async () => {
    const [first, second] = Object.values(plan.equipment);
    const equipment = {
      ...plan.equipment,
      [first!.id]: { ...first!, catalog_id: "p1" },
      [second!.id]: { ...second!, catalog_id: "p1" },
    };
    const file = new Uint8Array([1, 2, 3]);
    const bounds = { min: [0, 0, 0], max: [1, 1, 1] } as const;
    const withModel = await sceneBundle({ ...plan, equipment }, emptyScene("p"), {
      ...options,
      models: new Map([["p1", { url: "https://secret.example/signed", bounds, file }]]),
    });
    expect(withModel.settings.models.map((m) => m.file)).toEqual(["model-0.glb", "model-0.glb"]);
    expect(withModel.files.filter((f) => f.name.startsWith("model-"))).toEqual([
      { name: "model-0.glb", data: file },
    ]);
    const triangles = (b: Bundle) =>
      readGlb(fileOf(b, "scene.glb")).gltf.accessors.reduce((sum, a) => sum + a.count, 0);
    expect(triangles(withModel)).toBeLessThan(triangles(bundle));
    // The address of the file is of the client: it does not travel.
    expect(JSON.stringify(withModel.settings)).not.toContain("secret.example");
  }, 30_000);

  it("never carries the names the person wrote", async () => {
    const [piece] = Object.values(plan.equipment);
    const named = {
      ...plan,
      equipment: { ...plan.equipment, [piece!.id]: { ...piece!, label: "Cliente Secreto" } },
    };
    const packed = Buffer.from(
      packBundle(await sceneBundle(named, emptyScene("Secreto"), options)),
    );
    expect(packed.includes("Secreto")).toBe(false);
  }, 30_000);

  it("carries the finish the person chose", async () => {
    const [piece] = Object.values(plan.equipment);
    const scene: SceneDoc = {
      ...emptyScene("p"),
      materials: { [piece!.id]: { material: "roble" } },
    };
    const oak = await sceneBundle(plan, scene, options);
    expect(Object.keys(bundle.settings.materials)).not.toContain("roble");
    expect(oak.settings.materials.roble).toMatchObject({ color_file: "roble-color.jpg" });
  }, 30_000);

  it("packs with a heading that says what comes and how long it is", () => {
    const packed = Buffer.from(packBundle(bundle));
    const size = packed.readUInt32BE(0);
    const heading = JSON.parse(packed.toString("utf8", 4, 4 + size)) as {
      files: { name: string; size: number }[];
    };
    expect(heading.files.map((f) => f.name)).toEqual(bundle.files.map((f) => f.name));
    expect(4 + size + heading.files.reduce((sum, f) => sum + f.size, 0)).toBe(packed.length);
  });
});
