import { availableParallelism } from "node:os";
import { describe, expect, it } from "vitest";
import { demoScene } from "../src/demo.ts";
import { renderStill, sceneFromJson } from "../src/index.ts";

const small = { width: 64, height: 40, spp: 4 } as const;

describe("renderStill", () => {
  it("gives the same bytes with one worker or several, and other ones with another seed", async () => {
    const scene = demoScene();
    const one = await renderStill(scene, { ...small, workers: 1 });
    const many = await renderStill(scene, { ...small, workers: 4 });
    const other = await renderStill(scene, { ...small, workers: 4, seed: 2 });
    expect(Buffer.from(one.rgba).equals(Buffer.from(many.rgba))).toBe(true);
    expect(Buffer.from(one.rgba).equals(Buffer.from(other.rgba))).toBe(false);
    expect(one.rgba.length).toBe(64 * 40 * 4);
    expect(many.stats.workers).toBeLessThanOrEqual(Math.max(1, availableParallelism() - 2));
    expect(many.stats.spp).toBe(4);
  });

  it("the demo kitchen does not come out dark", async () => {
    const { rgba } = await renderStill(demoScene(), { ...small, spp: 8 });
    let sum = 0;
    for (let i = 0; i < rgba.length; i += 4) sum += rgba[i + 1]!;
    expect(sum / (rgba.length / 4)).toBeGreaterThan(110);
    expect(sum / (rgba.length / 4)).toBeLessThan(215);
  });

  it("reports progress and stops when cancelled", async () => {
    const stop = new AbortController();
    let calls = 0;
    let stopped = Infinity;
    const job = renderStill(demoScene(), {
      width: 640,
      height: 400,
      spp: 4096,
      signal: stop.signal,
      onProgress: ({ done }) => {
        expect(done).toBeGreaterThan(0);
        if (++calls !== 3) return;
        stopped = performance.now();
        stop.abort();
      },
    });
    await expect(job).rejects.toMatchObject({ name: "AbortError" });
    // From the moment it is cancelled: getting ready takes as long as the machine is busy.
    const took = performance.now() - stopped;
    expect(took).toBeGreaterThanOrEqual(0);
    expect(took).toBeLessThan(5000);
    const late = AbortSignal.abort();
    await expect(renderStill(demoScene(), { ...small, signal: late })).rejects.toMatchObject({
      name: "AbortError",
    });
  });

  it("stops at the time budget and returns what there is", async () => {
    const photo = await renderStill(demoScene(), {
      width: 160,
      height: 100,
      spp: 60000,
      seconds: 1.5,
    });
    expect(photo.stats.stopped_by_time).toBe(true);
    expect(photo.stats.spp).toBeGreaterThanOrEqual(1);
    // All the samples would take many minutes; the margin is for a busy machine.
    expect(photo.stats.total_ms).toBeLessThan(8000);
  });

  it("rejects a broken scene with a message that says what is wrong", async () => {
    const scene = demoScene();
    const bad = { ...scene, materials: scene.materials.slice(0, 1) };
    await expect(renderStill(bad, small)).rejects.toThrow(/material/);
    const nan = scene.triangles.positions.slice();
    nan[4] = NaN;
    await expect(
      renderStill({ ...scene, triangles: { ...scene.triangles, positions: nan } }, small),
    ).rejects.toThrow(/positions/);
    await expect(renderStill(scene, { ...small, width: 0 })).rejects.toThrow(/width/);
  });

  it("reads a scene from JSON, textures as base64", () => {
    const text = JSON.stringify({
      triangles: { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], uvs: [0, 0, 1, 0, 0, 1], material: [0] },
      materials: [
        {
          color: [1, 1, 1],
          metalness: 0,
          roughness: 1,
          texture: { width: 1, height: 1, rgba: "/wAA/w==" },
        },
      ],
      lights: [],
      camera: { position: [0, 0, 2], target: [0, 0, 0], fov_deg: 40 },
    });
    const scene = sceneFromJson(text);
    expect([...scene.materials[0]!.texture!.rgba]).toEqual([255, 0, 0, 255]);
    expect(scene.triangles.positions).toBeInstanceOf(Float32Array);
    expect(() => sceneFromJson("{}")).toThrow(/triangles/);
  });
});
