import { describe, expect, it } from "vitest";

import { floorAt, gripAt, slideOf } from "../src/carry.ts";
import { type Look, rayAt, screenPoint } from "../src/screen.ts";

/** Standing at the height of the eyes, looking 4 m ahead and a little down. */
const inside: Look = {
  position: { x: 0, y: 1.6, z: 4 },
  target: { x: 0, y: 1, z: 0 },
  fov_deg: 60,
  width: 1000,
  height: 800,
};
const above: Look = {
  position: { x: 2, y: 8, z: 2 },
  target: { x: 2, y: 0, z: 2 },
  fov_deg: 45,
  width: 800,
  height: 800,
};

describe("from the screen to the model and back", () => {
  it("the middle of the screen is what the person looks at", () => {
    const at = screenPoint(inside.target, inside);
    expect(at?.x).toBeCloseTo(500, 6);
    expect(at?.y).toBeCloseTo(400, 6);
  });

  it("what is behind is nowhere on the screen", () => {
    expect(screenPoint({ x: 0, y: 1, z: 9 }, inside)).toBeNull();
  });

  it("the ray of a pixel goes through what is seen there", () => {
    for (const look of [inside, above]) {
      for (const p of [
        { x: 0.7, y: 0.4, z: 1 },
        { x: 1.5, y: 0.9, z: 2.6 },
      ]) {
        const at = screenPoint(p, look)!;
        const { from, dir } = rayAt(at.x, at.y, look);
        const t = (p.y - from.y) / dir.y;
        expect(from.x + dir.x * t).toBeCloseTo(p.x, 6);
        expect(from.z + dir.z * t).toBeCloseTo(p.z, 6);
      }
    }
  });
});

describe("carrying a piece", () => {
  const drag = (look: Look, from: { x: number; y: number; z: number }, to: typeof from) => {
    const [a, b] = [screenPoint(from, look)!, screenPoint(to, look)!];
    const grip = gripAt(from, rayAt(a.x, a.y, look));
    return slideOf(grip, rayAt(b.x, b.y, look));
  };

  it("the place that was grabbed stays under the finger, in millimetres of the plan", () => {
    const by = drag(above, { x: 1.5, y: 0.9, z: 2 }, { x: 2.7, y: 0.9, z: 1.4 });
    expect(by?.x).toBeCloseTo(1200, 3);
    expect(by?.y).toBeCloseTo(-600, 3);
    const near = drag(inside, { x: 0.5, y: 0.9, z: 1 }, { x: -0.3, y: 0.9, z: 0.2 });
    expect(near?.x).toBeCloseTo(-800, 3);
    expect(near?.y).toBeCloseTo(-800, 3);
  });

  it("the floor under a finger, in millimetres of the plan, and nothing over the horizon", () => {
    for (const look of [above, inside]) {
      const at = screenPoint({ x: 1.2, y: 0, z: 0.4 }, look)!;
      const floor = floorAt(rayAt(at.x, at.y, look));
      expect(floor?.x).toBeCloseTo(1200, 3);
      expect(floor?.y).toBeCloseTo(400, 3);
    }
    expect(floorAt(rayAt(500, 5, inside))).toBeNull();
  });

  it("over the horizon the piece stays where it was", () => {
    const from = { x: 0.5, y: 0.9, z: 1 };
    const at = screenPoint(from, inside)!;
    const grip = gripAt(from, rayAt(at.x, at.y, inside));
    expect(slideOf(grip, rayAt(500, 5, inside))).toBeNull();
  });

  it("a hood at the height of the eyes goes sideways, without flying away", () => {
    const from = { x: 0.2, y: 1.55, z: 1 };
    const at = screenPoint(from, inside)!;
    const grip = gripAt(from, rayAt(at.x, at.y, inside));
    const by = slideOf(grip, rayAt(at.x + 100, at.y + 3, inside))!;
    expect(by.x).toBeGreaterThan(200);
    expect(by.x).toBeLessThan(800);
    // Across the line of sight: neither closer nor further.
    const [dx, dz] = [from.x - inside.position.x, from.z - inside.position.z];
    expect(by.x * dx + by.y * dz).toBeCloseTo(0, 3);
  });
});
