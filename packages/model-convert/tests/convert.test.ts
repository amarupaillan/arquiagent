import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

import { parseGlb } from "@arquiagent/scene-core/glb";
import { Box3, type Mesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { expect, it } from "vitest";

import { convertModel, type ConvertOptions, type Format, saysUnits } from "../src/index.ts";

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
  ["horno.igs.gz", "iges", 1],
])("%s keeps its measures within 1 %%, stands up and looks to the front", async (name, as, k) => {
  const oven = await convert(name, as);
  near(oven.w, OVEN.w * k);
  near(oven.d, OVEN.d * k);
  near(oven.h, OVEN.h * k);
  expect(oven.min[1]).toBeCloseTo(0, 3);
  // Neither of these two files has colours.
  if (as === "obj" || as === "iges") return;
  const redness = (c: number[]) => (c[0] ?? 0) - (c[1] ?? 0) - (c[2] ?? 0);
  const pipe = [...oven.parts].sort((a, b) => redness(b.color) - redness(a.color))[0]!;
  // On top, to the right and behind.
  expect(pipe.min[1]! / k).toBeGreaterThan(0.9);
  expect(pipe.min[0]).toBeGreaterThan(0);
  expect(pipe.max[2]).toBeLessThan(0);
});

/** Millimetres, Z up, front to -Y: the way a drawing has it. Always a box of 600 × 700 × 850. */
const BOX = (() => {
  const at = (k: number): number[] => [k & 1 ? 600 : 0, k & 2 ? 700 : 0, k & 4 ? 850 : 0];
  const quads = ["0462", "1375", "0154", "2673", "0231", "4576"].map((q) => [...q].map(Number));
  return {
    corners: [0, 1, 2, 3, 4, 5, 6, 7].map(at),
    faces: quads.flatMap(([a, b, c, d]) => [
      [a!, b!, c!],
      [a!, c!, d!],
    ]),
  };
})();
const stlOf = (): Uint8Array => {
  const out = Buffer.alloc(84 + 50 * BOX.faces.length);
  out.write("solid hecho por una maquina");
  out.writeUInt32LE(BOX.faces.length, 80);
  for (const [i, face] of BOX.faces.entries()) {
    const numbers = face.flatMap((corner) => BOX.corners[corner]!);
    for (const [k, n] of numbers.entries()) out.writeFloatLE(n, 84 + 50 * i + 12 + 4 * k);
  }
  return new Uint8Array(out);
};
const stlTextOf = (): Uint8Array =>
  new TextEncoder().encode(
    `solid caja\n${BOX.faces
      .map(
        (face) =>
          `facet normal 0 0 0\nouter loop\n${face.map((c) => `vertex ${BOX.corners[c]!.join(" ")}`).join("\n")}\nendloop\nendfacet`,
      )
      .join("\n")}\nendsolid caja\n`,
  );
const maxOf = (picture = false): Uint8Array => {
  const chunk = (id: number, ...inside: Buffer[]): Buffer => {
    const body = Buffer.concat(inside);
    const head = Buffer.alloc(6);
    head.writeUInt16LE(id, 0);
    head.writeUInt32LE(6 + body.byteLength, 2);
    return Buffer.concat([head, body]);
  };
  const shorts = (...n: number[]): Buffer => Buffer.from(new Uint16Array(n).buffer);
  const points = Buffer.from(new Float32Array(BOX.corners.flat()).buffer);
  const skin = chunk(
    0xafff,
    chunk(0xa000, Buffer.from("piel\0")),
    chunk(0xa200, chunk(0xa300, Buffer.from("a.png\0"))),
  );
  const mesh = chunk(
    0x4100,
    chunk(0x4110, shorts(BOX.corners.length), points),
    chunk(0x4120, shorts(BOX.faces.length, ...BOX.faces.flatMap((face) => [...face, 0]))),
  );
  return new Uint8Array(
    chunk(
      0x4d4d,
      chunk(0x3d3d, ...(picture ? [skin] : []), chunk(0x4000, Buffer.from("caja\0"), mesh)),
    ),
  );
};
const daeOf = (before = "", diffuse = "<color>0.8 0.1 0.1 1</color>"): Uint8Array =>
  new TextEncoder().encode(`<?xml version="1.0"?>${before}
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
<asset><unit name="centimeter" meter="0.01"/><up_axis>Z_UP</up_axis></asset>
<library_images><image id="i"><init_from>http://ejemplo.invalid/a.png</init_from></image></library_images>
<library_effects><effect id="e"><profile_COMMON><newparam sid="su"><surface type="2D"><init_from>i</init_from></surface></newparam><newparam sid="sa"><sampler2D><source>su</source></sampler2D></newparam><technique sid="c"><lambert><diffuse>${diffuse}</diffuse></lambert></technique></profile_COMMON></effect></library_effects>
<library_materials><material id="m"><instance_effect url="#e"/></material></library_materials>
<library_geometries><geometry id="g"><mesh>
<source id="p"><float_array id="pa" count="24">${BOX.corners
    .flat()
    .map((n) => n / 10)
    .join(" ")}</float_array>
<technique_common><accessor source="#pa" count="8" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>
<vertices id="v"><input semantic="POSITION" source="#p"/></vertices>
<triangles count="12" material="rojo"><input semantic="VERTEX" source="#v" offset="0"/><p>${BOX.faces.flat().join(" ")}</p></triangles>
</mesh></geometry></library_geometries>
<library_visual_scenes><visual_scene id="s"><node><instance_geometry url="#g"><bind_material><technique_common><instance_material symbol="rojo" target="#m"/></technique_common></bind_material></instance_geometry></node></visual_scene></library_visual_scenes>
<scene><instance_visual_scene url="#s"/></scene></COLLADA>`);
const sizeOf = async (bytes: Uint8Array, format: Format, options?: ConvertOptions) =>
  new Box3()
    .setFromPoints((await trianglesOf(bytes, format, options)).flatMap(({ points }) => points))
    .getSize(new Vector3())
    .toArray()
    .map((n) => +n.toFixed(4));

it("STL and 3DS keep their numbers, and stand up from Z", async () => {
  for (const [bytes, as] of [
    [stlOf(), "stl"],
    [stlTextOf(), "stl"],
    [maxOf(), "3ds"],
  ] as const) {
    expect(await sizeOf(bytes, as)).toEqual([600, 850, 700]);
    const [volume, against] = await insideOut(bytes, as);
    near(volume, 600 * 700 * 850);
    expect(against).toBe(0);
    // The product says that it already was on its feet.
    expect(await sizeOf(bytes, as, { like: { w: 600, d: 850, h: 700 } })).toEqual([600, 700, 850]);
  }
});

it("a Collada file comes in its units, on its feet, in its colour and without its pictures", async () => {
  expect(await sizeOf(daeOf(), "dae")).toEqual([0.6, 0.85, 0.7]);
  const answer = await convertModel(daeOf(), "dae");
  const { json } = parseGlb("glb" in answer ? answer.glb : new Uint8Array());
  expect(JSON.stringify(json)).not.toContain("invalid");
  const [look] = json.materials as unknown as Array<{
    pbrMetallicRoughness: { baseColorFactor: number[] };
  }>;
  const [r = 0, g = 1] = look!.pbrMetallicRoughness.baseColorFactor;
  expect(r).toBeGreaterThan(g * 3);
});

it("a file with pictures opens without them", async () => {
  const painted = daeOf("", '<texture texture="sa" texcoord="UV"/>');
  expect(new TextDecoder().decode(painted)).toContain("<texture");
  expect(await sizeOf(painted, "dae")).toEqual([0.6, 0.85, 0.7]);
  expect(await sizeOf(maxOf(true), "3ds")).toEqual([600, 850, 700]);
});

it("a Collada file with X up stands up, and one that says nothing opens and is not a size", async () => {
  const change = (from: RegExp, to: string): Uint8Array =>
    new TextEncoder().encode(new TextDecoder().decode(daeOf()).replace(from, to));
  expect(await sizeOf(change(/Z_UP/, "X_UP"), "dae")).toEqual([0.7, 0.6, 0.85]);
  expect(saysUnits(daeOf(), "dae")).toBe(true);
  for (const bytes of [change(/<asset>.*<\/asset>/, ""), change(/<unit[^>]*>/, "")]) {
    expect("glb" in (await convertModel(bytes, "dae"))).toBe(true);
    expect(saysUnits(bytes, "dae")).toBe(false);
  }
});

it("XML that grows by itself or is cut does not hang the program", async () => {
  const lines = [..."abcdefghij"].map(
    (name, i, all) => `<!ENTITY ${name} "${i ? `&${all[i - 1]};`.repeat(10) : "ja"}">`,
  );
  const bomb = daeOf(`<!DOCTYPE COLLADA [${lines.join("")}]>`);
  const text = new TextDecoder().decode(bomb).replace("centimeter", "&j;");
  for (const bytes of [new TextEncoder().encode(text), daeOf().slice(0, 1500)]) {
    expect(await convertModel(bytes, "dae", { milliseconds: 10_000 })).toEqual({ why: "damaged" });
  }
});

it("a glTF with everything inside is packed, and one that lacks files says so", async () => {
  const answer = await convertModel(file("horno.step.gz"), "step");
  const { json, bin } = parseGlb("glb" in answer ? answer.glb : new Uint8Array());
  const data = `data:application/octet-stream;base64,${Buffer.from(bin).toString("base64")}`;
  const withUri = (uri: string, more = {}): Uint8Array =>
    new TextEncoder().encode(
      JSON.stringify({ ...json, buffers: [{ byteLength: bin.byteLength, uri }], ...more }),
    );
  const photo = { images: [{ uri: "data:image/png;base64,iVBORw0KGgo=" }] };
  const [w, h, d] = await sizeOf(withUri(data), "gltf");
  near(w! * 1000, OVEN.w);
  near(h! * 1000, OVEN.h);
  near(d! * 1000, OVEN.d);
  const packed = await convertModel(withUri(data, photo), "gltf");
  const read = parseGlb("glb" in packed ? packed.glb : new Uint8Array());
  expect(JSON.stringify(read.json)).not.toContain('"uri"');
  expect((read.json as { images?: object[] }).images).toMatchObject([{ mimeType: "image/png" }]);
  for (const uri of ["horno.bin", "http://ejemplo.invalid/horno.bin", "file:///etc/passwd"]) {
    expect(await convertModel(withUri(uri), "gltf")).toEqual({ why: "apart" });
  }
  expect(await convertModel(withUri(data, { images: [{ uri: "a.png" }] }), "gltf")).toEqual({
    why: "apart",
  });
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
