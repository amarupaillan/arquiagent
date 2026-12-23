import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

import { parseGlb } from "@arquiagent/scene-core/glb";
import { expect, it } from "vitest";

import { convertModel, type ConvertOptions, type Format } from "../src/index.ts";

/** An oven of our own, 870 × 790 × 1070 mm: door to the front, red pipe on top, behind. */
const OVEN = { w: 870, d: 805, h: 1070 };
const file = (name: string): Uint8Array => {
  const bytes = readFileSync(join(import.meta.dirname, "files", name));
  return new Uint8Array(name.endsWith(".gz") ? gunzipSync(bytes) : bytes);
};

interface Accessor {
  min?: number[];
  max?: number[];
  count: number;
}
const convert = async (name: string, format: Format, options?: ConvertOptions) => {
  const answer = await convertModel(file(name), format, options);
  if ("why" in answer) throw new Error(answer.why);
  const { json } = parseGlb(answer.glb);
  const accessors = json.accessors as unknown as Accessor[];
  const parts = (json.meshes?.[0]?.primitives ?? []).map((part) => {
    const { min = [], max = [] } = accessors[part.attributes["POSITION"] ?? -1] ?? {};
    const { pbrMetallicRoughness: look } = (
      json.materials as unknown as Array<{
        pbrMetallicRoughness: { baseColorFactor: number[] };
      }>
    )[(part as { material?: number }).material ?? 0]!;
    return { min, max, color: look.baseColorFactor };
  });
  const edge = (pick: "min" | "max") =>
    [0, 1, 2].map((k) => Math[pick](...parts.map((part) => part[pick][k] ?? NaN)));
  const [min, max] = [edge("min"), edge("max")];
  const size = (k: number) => ((max[k] ?? 0) - (min[k] ?? 0)) * 1000;
  return { parts, min, max, w: size(0), h: size(1), d: size(2) };
};
const near = (got: number, wanted: number) =>
  expect(Math.abs(got - wanted) / wanted).toBeLessThan(0.01);

it.each<[string, Format, number]>([
  ["horno.step.gz", "step", 1],
  // The same drawing, whose numbers are centimetres.
  ["horno-cm.step.gz", "step", 10],
  ["horno.fbx", "fbx", 1],
  ["horno-m.fbx", "fbx", 1],
  ["horno.obj", "obj", 1],
])("%s keeps its measures within 1 %%, stands up and looks to the front", async (name, as, k) => {
  const oven = await convert(name, as);
  near(oven.w, OVEN.w * k);
  near(oven.d, OVEN.d * k);
  near(oven.h, OVEN.h * k);
  expect(oven.min[1]).toBeCloseTo(0, 3);
  if (as === "obj") return;
  const redness = (c: number[]) => (c[0] ?? 0) - (c[1] ?? 0) - (c[2] ?? 0);
  const pipe = [...oven.parts].sort((a, b) => redness(b.color) - redness(a.color))[0]!;
  // On top, to the right and behind.
  expect(pipe.min[1]! / k).toBeGreaterThan(0.9);
  expect(pipe.min[0]).toBeGreaterThan(0);
  expect(pipe.max[2]).toBeLessThan(0);
});

it("an OBJ lying down stands up when the size of the product is known", async () => {
  const lying = await convert("horno-z.obj", "obj");
  expect(lying.h).toBeLessThan(lying.d);
  const oven = await convert("horno-z.obj", "obj", { like: OVEN });
  near(oven.h / oven.w, OVEN.h / OVEN.w);
  near(oven.d / oven.w, OVEN.d / OVEN.w);
});

it("a damaged, empty or foreign file is an answer, not a breakdown", async () => {
  const text = (value: string) => new TextEncoder().encode(value);
  expect(await convertModel(file("horno.step.gz").slice(0, 9000), "step")).toHaveProperty("why");
  expect(await convertModel(file("horno.fbx").slice(0, 9000), "fbx")).toEqual({ why: "damaged" });
  expect(await convertModel(text("v 0 0 0\n"), "obj")).toEqual({ why: "empty" });
  expect(await convertModel(text("v 0 0 0\nf 1 2 3\n"), "obj")).toHaveProperty("why");
  expect(await convertModel(new Uint8Array(51 * 1024 * 1024), "obj")).toEqual({ why: "too_big" });
});

it("stops when it takes too long, and refuses what an iPad cannot move", async () => {
  expect(await convertModel(file("horno.fbx"), "fbx", { milliseconds: 20 })).toEqual({
    why: "too_slow",
  });
  expect(await convertModel(file("horno.obj"), "obj", { megabytes: 40 })).toEqual({
    why: "out_of_memory",
  });
  const faces = "f 1 2 3\n".repeat(400_001);
  const heavy = new TextEncoder().encode(`v 0 0 0\nv 1 0 0\nv 0 1 1\n${faces}`);
  expect(await convertModel(heavy, "obj")).toEqual({ why: "too_heavy" });
});

it("a program that is not there is told apart from a bad file", async () => {
  await expect(
    convertModel(file("horno.obj"), "obj", { program: "/no/existe.ts" }),
  ).rejects.toThrow(/model-convert/);
});
