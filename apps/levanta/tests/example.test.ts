import { describe, expect, it } from "vitest";
import { coverage, missing, SIDES } from "../src/logic/coverage.ts";
import { exampleBackend, exampleGrey, exampleLook, exampleResult } from "../src/logic/example.ts";
import { judge, type Flaw, type Grey } from "../src/logic/quality.ts";
import { addPhoto, newPhotoId, type Room } from "../src/logic/room.ts";
import { sceneFrom } from "../src/logic/scene.ts";
import { uploadPhotos } from "../src/logic/upload.ts";
import { empty } from "./kitchen.ts";

/** What the camera screen does with the example, without the screen. */
function walk(): { room: Room; flaws: Flaw[] } {
  let room = empty();
  let last: Grey | null = null;
  const flaws: Flaw[] = [];
  for (let shot = 0; room.photos.length < 60; shot++) {
    const grey = exampleGrey(shot);
    const flaw = judge(grey, last, 0);
    if (flaw) {
      flaws.push(flaw);
      continue;
    }
    last = grey;
    room = addPhoto(room, { id: newPhotoId(room), ...exampleLook(room.photos.length) });
  }
  return { room, flaws };
}

describe("the example goes all the way without a server (AC-D1)", () => {
  it("completes the turn with 60 photos, with some bad ones on the way", () => {
    const { room, flaws } = walk();
    const { walls, floor } = coverage(room.photos, 0);
    expect([walls.size, floor.size]).toEqual([SIDES, SIDES]);
    expect(missing(room.photos, 0, 0)).toEqual({ what: "nothing" });
    expect(flaws).toEqual(["blurry", "dark", "dark", "burnt"]);
  });

  it("uploads to nowhere and comes back with the L kitchen", async () => {
    let now = 0;
    const backend = exampleBackend({ wait: async () => {}, now: () => now, hasSheet: () => false });
    const { room } = walk();
    const { outcome } = await uploadPhotos(room, {
      backend,
      read: async () => new Uint8Array(),
      save: async () => {},
      wait: async () => {},
      stopped: () => false,
    });
    expect(outcome).toBe("done");
    expect(backend.photos.size).toBe(60);
    const steps = [];
    for (now = 0; now <= 8_000; now += 4_000) steps.push((await backend.progress(room.scan)).step);
    expect(steps).toEqual(["shape", "equipment", "ready"]);
  });

  it("the made-up camera sees something wherever it looks", () => {
    for (let photo = 0; photo < 60; photo++) {
      const patches = sceneFrom(
        exampleResult(false),
        { x: 1.3, y: 1.1, z: 1.2 },
        exampleLook(photo),
        {
          width: 390,
          height: 508,
        },
      );
      expect(patches.length).toBeGreaterThan(2);
      expect(
        patches.flatMap(({ points }) => points).every(({ x, y }) => Number.isFinite(x + y)),
      ).toBe(true);
    }
  });
});
