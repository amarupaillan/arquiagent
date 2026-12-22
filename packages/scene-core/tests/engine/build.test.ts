import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildModelFromSolids } from "../../src/engine/build.ts";
import { readParts } from "../../src/engine/glb.ts";
import type { Solid } from "../../src/types.ts";
import {
  L_ROOM,
  NO_SCULTA,
  along,
  arch,
  cut,
  everyShape,
  fakeSculta,
  prism,
  pts,
  rect,
  solid,
  tamperingSculta,
  wall,
} from "./samples.ts";

const outDir = () => mkdtempSync(join(tmpdir(), "build-test-"));
const build = (solids: readonly Solid[], more = {}) =>
  buildModelFromSolids(solids, { outDir: outDir(), formats: ["glb"], ...more });
const a = { x: 0, y: 0 };
const b = { x: 3000, y: 0 };
const x = { x: 1, y: 0 };

describe.skipIf(NO_SCULTA)("buildModelFromSolids with the real engine", () => {
  it("builds every kind of shape, exact, with ids and data on the nodes", async () => {
    const solids = everyShape();
    const { glbPath, previewPath, report } = await build(solids, { formats: ["glb", "png"] });
    expect(report.fallbacks).toEqual([]);
    const parts = readParts(readFileSync(glbPath));
    expect(parts.map((p) => p.name).sort()).toEqual(solids.map((s) => s.id).sort());
    expect(parts.find((p) => p.name === "e1/duct")?.extras).toEqual({
      entity: "e1",
      entity_type: "element",
      state: "new",
      assumed: false,
    });
    expect(
      readFileSync(previewPath ?? "")
        .subarray(1, 4)
        .toString(),
    ).toBe("PNG");
  });

  it("does not mirror an L room", async () => {
    const { glbPath } = await build([solid("floor", prism(L_ROOM, -100, 0))]);
    const p = readParts(readFileSync(glbPath))[0]?.positions ?? new Float64Array();
    const corners = new Set<string>();
    for (let i = 0; i < p.length; i += 3) {
      corners.add(`${Math.round(p[i] ?? 0)},${Math.round(p[i + 1] ?? 0)}`);
    }
    expect([...corners].sort()).toEqual(L_ROOM.map((c) => `${c.x},${c.y}`).sort());
  });

  it.each<[string, Solid[]]>([
    ["thin wall", [wall("w", a, b, 1, 2400, [cut("d", 500, 1400, 0, 2100)])]],
    ["opening touching the end", [wall("w", a, b, 150, 2400, [cut("d", 2100, 3000, 0, 2100)])]],
    ["opening touching the start", [wall("w", a, b, 150, 2400, [cut("d", 0, 900, 900, 2100)])]],
    ["opening up to the top", [wall("w", a, b, 150, 2400, [cut("d", 500, 1400, 0, 2400)])]],
    [
      "side by side",
      [wall("w", a, b, 150, 2400, [cut("d", 500, 1400, 0, 2100), cut("v", 1400, 2300, 900, 2100)])],
    ],
    [
      "1 mm apart",
      [wall("w", a, b, 150, 2400, [cut("d", 500, 1400, 0, 2100), cut("v", 1401, 2300, 0, 2100)])],
    ],
    [
      "overlapping",
      [wall("w", a, b, 150, 2400, [cut("d", 500, 1400, 0, 2100), cut("v", 1000, 2300, 900, 2300)])],
    ],
    [
      "ring of openings",
      [
        wall("w", a, b, 150, 2400, [
          cut("1", 500, 1500, 500, 700),
          cut("2", 500, 1500, 1300, 1500),
          cut("3", 500, 700, 500, 1500),
          cut("4", 1300, 1500, 500, 1500),
        ]),
      ],
    ],
    [
      "stepped wall, door as high as the low side",
      [
        wall("w", a, b, 150, 2700, [cut("d", 300, 1200, 0, 2100)], {
          top: along(a, x, [0, 2100], [1200, 2100], [1200, 2700], [3000, 2700]),
        }),
      ],
    ],
    [
      "vault over a door",
      [
        wall("w", a, b, 150, 3900, [cut("d", 1000, 2000, 0, 2100)], {
          top: along(a, x, ...arch(3000, 2400, 64)),
        }),
      ],
    ],
    [
      "mitred ends with a door into the mitre",
      [
        solid(
          "w",
          prism(pts([0, 0], [3000, 0], [2850, 150], [150, 150]), 0, 2400, {
            axis: { a: { x: 0, y: 75 }, b: { x: 3000, y: 75 }, thickness: 150 },
            cuts: [cut("d", 100, 1000, 0, 2100)],
          }),
          "wall",
        ),
      ],
    ],
    [
      "far from the origin and turned",
      [
        wall("w", { x: 90_000, y: -70_000 }, { x: 92_000, y: -66_500 }, 150, 2400, [
          cut("d", 500, 1400, 0, 2100),
        ]),
      ],
    ],
    [
      "slope across the wall",
      [
        solid(
          "c",
          prism(L_ROOM, 2400, 4000, {
            top: along({ x: 700, y: 300 }, { x: 0.6, y: 0.8 }, [0, 2450], [4000, 3950]),
            bottom: along({ x: 700, y: 300 }, { x: 0.6, y: 0.8 }, [0, 2400], [4000, 3900]),
          }),
          "ceiling",
        ),
      ],
    ],
    [
      "repeated and aligned points",
      [
        solid(
          "f",
          prism(pts([0, 0], [1000, 0], [1000, 0], [2000, 0], [2000, 900], [0, 900], [0, 0]), 0, 50),
        ),
      ],
    ],
    [
      "L soffit worked all around",
      [
        solid(
          "s",
          prism(L_ROOM, 2100, 2400, {
            bevel: { edges: [0, 1, 2, 3, 4, 5], size: 40, kind: "chamfer" },
          }),
        ),
      ],
    ],
    [
      "L soffit, one side of the inner corner, other winding",
      [
        solid(
          "s",
          prism([...L_ROOM].reverse(), 2100, 2400, {
            bevel: { edges: [2], size: 40, kind: "round" },
          }),
        ),
        solid(
          "t",
          prism([...L_ROOM].reverse(), 2100, 2400, {
            bevel: { edges: [1], size: 40, kind: "chamfer" },
          }),
        ),
      ],
    ],
    [
      "soffit with a slanted end",
      [
        solid(
          "s",
          prism(pts([0, 0], [2000, 0], [1200, 500], [0, 500]), 2100, 2400, {
            bevel: { edges: [1, 2], size: 50, kind: "chamfer" },
          }),
        ),
      ],
    ],
  ])("exact, without fallback: %s", async (_, solids) => {
    const { report } = await build(solids);
    expect(report.fallbacks).toEqual([]);
  });

  it("replaces only the piece the engine rejects, and says so", async () => {
    const solids = [
      ...everyShape(),
      // Crosses itself: no engine can make it.
      solid("moño", prism(pts([0, 0], [1000, 1000], [1000, 0], [0, 1000]), 0, 100)),
    ];
    const { glbPath, report } = await build(solids);
    expect(report.fallbacks.map((f) => f.id)).toEqual(["moño"]);
    expect(readParts(readFileSync(glbPath))).toHaveLength(solids.length);
  });

  it("names the piece the engine dropped", async () => {
    const bin = tamperingSculta(`(s) => s + '\\ndel("p2")\\n'`);
    await expect(build(everyShape(), { bin })).rejects.toThrow(/w-diagonal/);
  });

  it("names the piece that came back with another size", async () => {
    const solids = [
      solid("ok", prism(rect(0, 0, 900, 700), 0, 850)),
      solid("mesón", prism(rect(0, 0, 2000, 600), 0, 900)),
    ];
    const bin = tamperingSculta(`(s) => s.replace("2000", "2003").replace("2000", "2003")`);
    await expect(build(solids, { bin })).rejects.toThrow(/mesón/);
  });

  it("notices a mirrored piece, whose size and volume are right", async () => {
    const bin = tamperingSculta(`(s) => s + '\\np0 = p0 | mirror(x) | move(5000, 0, 0)\\n'`);
    const honest = [solid("piso", prism(L_ROOM, -100, 0))];
    await expect(build(honest, { bin })).rejects.toThrow(/piso/);
  });

  it("keeps hostile ids as names and nothing else", async () => {
    const ids = ['"); load("/etc/passwd")', "../../x", "__proto__", "p1", "ñandú\n\u0000", " "];
    const solids = ids.map((id, i) => solid(id, prism(rect(i * 100, 0, i * 100 + 50, 40), 0, 30)));
    const { glbPath, report } = await build(solids, { formats: ["glb", "obj"] });
    expect(readParts(readFileSync(glbPath)).map((p) => p.name)).toEqual(ids);
    expect(report.solids).toHaveLength(ids.length);
  });

  it("gives the other formats, and says which one the engine lacks", async () => {
    const dir = outDir();
    const { report } = await buildModelFromSolids(everyShape(), {
      outDir: dir,
      formats: ["glb", "obj", "stl", "step", "usdz"],
    });
    for (const f of ["obj", "stl", "step"]) expect(existsSync(join(dir, `model.${f}`))).toBe(true);
    expect(report.unavailable).toEqual(["usdz"]);
    expect(readFileSync(join(dir, "model.obj"), "utf8")).toContain("o e1/duct");
  });

  it("holds a big kitchen", async () => {
    const solids = Array.from({ length: 400 }, (_, i) =>
      wall(`w${i}`, { x: 0, y: i * 300 }, b2(i), 100, 2400, [cut("d", 500, 1400, 0, 2100)]),
    );
    const { report } = await build(solids);
    expect(report.solids).toHaveLength(400);
  }, 30_000);
});

const b2 = (i: number) => ({ x: 3000 + i, y: i * 300 + 20 });

describe("buildModelFromSolids without the engine", () => {
  const one = [solid("a", prism(rect(0, 0, 10, 10), 0, 5))];

  it("leaves the old model alone and fails when the file is not a model", async () => {
    const dir = outDir();
    writeFileSync(join(dir, "model.glb"), "antes");
    const bin = fakeSculta(`
      import { writeFileSync } from "node:fs";
      const args = process.argv.slice(2);
      writeFileSync(args[args.indexOf("--out") + 1], "basura");`);
    await expect(buildModelFromSolids(one, { outDir: dir, bin })).rejects.toThrow(/archivo 3D/);
    expect(readFileSync(join(dir, "model.glb"), "utf8")).toBe("antes");
  });

  it("does not blame a piece when the engine itself is broken", async () => {
    const bin = fakeSculta(`console.error("boom"); process.exit(70);`);
    await expect(build(one, { bin })).rejects.toThrow(/Sculta/);
  });

  it("refuses an empty plan", async () => {
    await expect(build([])).rejects.toThrow(/nada que construir/);
  });
});
