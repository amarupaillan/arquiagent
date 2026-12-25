import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

import { parseGlb } from "@arquiagent/scene-core/glb";
import { Box3, type Mesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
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
const isAlive = (pid: number): boolean => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

const cube = (w: number, h: number, d: number): string =>
  `${[0, 1, 2, 3, 4, 5, 6, 7].map((k) => `v ${k & 1 ? w : 0} ${k & 2 ? h : 0} ${k & 4 ? d : 0}`).join("\n")}
f 1 3 4 2\nf 5 6 8 7\nf 1 2 6 5\nf 3 7 8 4\nf 1 5 7 3\nf 2 4 8 6\n`;

/** Triangles of the result: corners and normals, in metres. */
async function trianglesOf(bytes: Uint8Array, format: Format, options?: ConvertOptions) {
  const answer = await convertModel(bytes, format, options);
  if ("why" in answer) throw new Error(answer.why);
  const { scene } = await new GLTFLoader().parseAsync(answer.glb.slice().buffer, "");
  const triangles: Array<{ points: Vector3[]; normal: Vector3 }> = [];
  scene.traverse((node) => {
    const { geometry } = node as Partial<Mesh>;
    if (!geometry) return;
    const { position, normal } = (geometry.index ? geometry.toNonIndexed() : geometry).attributes;
    for (let i = 0; position && normal && i < position.count; i += 3) {
      triangles.push({
        points: [i, i + 1, i + 2].map((at) => new Vector3().fromBufferAttribute(position, at)),
        normal: new Vector3().fromBufferAttribute(normal, i),
      });
    }
  });
  return triangles;
}
const convertText = async (text: string, options: ConvertOptions): Promise<number[]> => {
  const triangles = await trianglesOf(new TextEncoder().encode(text), "obj", options);
  return new Box3()
    .setFromPoints(triangles.flatMap(({ points }) => points))
    .getSize(new Vector3())
    .toArray();
};
const crossOf = ([a, b, c]: Vector3[]): Vector3 => b!.clone().sub(a!).cross(c!.clone().sub(a!));
const areaOf = async (bytes: Uint8Array, format: Format): Promise<number> =>
  (await trianglesOf(bytes, format)).reduce(
    (sum, { points }) => sum + crossOf(points).length() / 2,
    0,
  );
/** Volume it closes, and how many triangles look against their normal. */
const insideOut = async (bytes: Uint8Array, format: Format): Promise<[number, number]> => {
  const triangles = await trianglesOf(bytes, format);
  const volume = triangles.reduce(
    (sum, { points: [a, b, c] }) => sum + a!.dot(b!.clone().cross(c!)),
    0,
  );
  const against = triangles.filter(({ points, normal }) => crossOf(points).dot(normal) < 0);
  return [volume / 6, against.length];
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

it("an OBJ that already stood is left alone, even if another side fits better", async () => {
  // Without its legs and with its handle: 0.80 wide, 0.72 high, 0.75 deep.
  const box = await convertText(cube(0.8, 0.72, 0.75), { like: { w: 800, d: 700, h: 850 } });
  expect(box.map((size) => Number(size.toFixed(2)))).toEqual([0.8, 0.72, 0.75]);
});

it("a face with a notch keeps its notch", async () => {
  const l = "v 0 0 0\nv 1 0 0\nv 1 .1 0\nv .1 .1 0\nv .1 1 0\nv 0 1 0\n";
  for (const face of [
    "f 1 2 3 4 5 6",
    "f 6 5 4 3 2 1",
    "f -6 -5 -4 -3 -2 -1",
    "f 1 2 3 \\\n4 5 6",
  ]) {
    expect(await areaOf(new TextEncoder().encode(`${l}${face}\n`), "obj")).toBeCloseTo(0.19, 5);
  }
});

it("an FBX with a picture keeps its shape", async () => {
  const box = await convert("con-foto.fbx", "fbx");
  near(box.w, 800);
  near(box.h, 850);
});

it("a group that was turned keeps its turn when the file has Z up", async () => {
  const box = await convert("grupo-girado.fbx", "fbx");
  near(box.h, 1700);
});

it("a mirrored part is not inside out", async () => {
  const [volume, against] = await insideOut(file("espejo.fbx"), "fbx");
  expect(volume).toBeCloseTo(0.8 * 0.7 * 0.85, 3);
  expect(against).toBe(0);
});

it("stops by itself if who asked is gone", async () => {
  const program = join(import.meta.dirname, "../src/main.ts");
  const limits = JSON.stringify({ format: "obj", megabytes: 1536, milliseconds: 60_000 });
  // Its input stays open: it would wait forever.
  const parent = spawn(
    process.execPath,
    [
      "-e",
      `const c=require("child_process").spawn(process.execPath,[${JSON.stringify(program)},${JSON.stringify(limits)}],{stdio:["pipe","ignore","ignore"]});console.log(c.pid);setInterval(()=>{},1000)`,
    ],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  const pid = Number(await new Promise((done) => parent.stdout.once("data", done)));
  await new Promise((done) => setTimeout(done, 1500));
  expect(isAlive(pid)).toBe(true);
  parent.kill("SIGKILL");
  await expect.poll(() => isAlive(pid), { timeout: 5000 }).toBe(false);
}, 15_000);

it("a damaged, empty or foreign file is an answer, not a breakdown", async () => {
  const text = (value: string) => new TextEncoder().encode(value);
  expect(await convertModel(file("horno.step.gz").slice(0, 9000), "step")).toHaveProperty("why");
  expect(await convertModel(file("horno.fbx").slice(0, 9000), "fbx")).toEqual({ why: "damaged" });
  expect(await convertModel(text("v 0 0 0\n"), "obj")).toEqual({ why: "empty" });
  expect(await convertModel(text("v 0 0 0\nf 1 2 3\n"), "obj")).toHaveProperty("why");
  expect(await convertModel(new Uint8Array(51 * 1024 * 1024), "obj")).toEqual({ why: "too_big" });
});

it("joins the loose triangles and the solids of a DWG, both in millimetres", async () => {
  const floor = new Float32Array([0, 0, -500, 100, 0, -500, 0, 100, -500]);
  const answer = {
    meshes: [{ color: [1, 0, 0], position: Buffer.from(floor.buffer).toString("base64") }],
    step: new TextDecoder().decode(file("horno.step.gz")),
  };
  const parts = (value: object) => new TextEncoder().encode(JSON.stringify(value));
  const heights = async (value: object, format: "parts" | "step") => {
    const made = await convertModel(
      format === "step" ? file("horno.step.gz") : parts(value),
      format,
    );
    if (!("glb" in made)) throw new Error(made.why);
    const glb = Buffer.from(made.glb);
    const { accessors } = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString()) as {
      accessors: Array<{ min?: number[]; max?: number[] }>;
    };
    const has = accessors.flatMap(({ min, max }) => (min && max ? [[min[1]!, max[1]!]] : []));
    return [Math.min(...has.map(([low]) => low!)), Math.max(...has.map(([, high]) => high!))];
  };
  const [, top] = await heights({}, "step");
  const both = await heights(answer, "parts");
  expect(both[0]).toBeCloseTo(-0.5);
  expect(both[1]).toBeCloseTo(top!);
  expect(await convertModel(parts({ meshes: [], step: null }), "parts")).toEqual({ why: "empty" });
  expect(await convertModel(parts({ step: 3 }), "parts")).toEqual({ why: "damaged" });
});

it("stops when it takes too long, and refuses what an iPad cannot move", async () => {
  expect(await convertModel(file("horno.fbx"), "fbx", { milliseconds: 20 })).toEqual({
    why: "too_slow",
  });
  // The memory is looked at every 100 ms: a small file would finish before the first look.
  expect(await convertModel(file("horno.step.gz"), "step", { megabytes: 80 })).toEqual({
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
