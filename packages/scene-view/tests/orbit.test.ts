import { describe, expect, it } from "vitest";

import { eyeOf, homePose, insidePose, pan, type Pose, roomy, rotate, zoom } from "../src/orbit.ts";

const box = { min: { x: 0, y: 0, z: 0 }, max: { x: 6, y: 2.4, z: 4 } };
const L = [
  { x: 0, z: 0 },
  { x: 6, z: 0 },
  { x: 6, z: 2 },
  { x: 2, z: 2 },
  { x: 2, z: 5 },
  { x: 0, z: 5 },
];

describe("around the model", () => {
  it("starts above, in front of the bottom of the plan", () => {
    const { position } = eyeOf(homePose(box, 45, 1.3));
    expect(position.y).toBeGreaterThan(box.max.y);
    expect(position.z).toBeGreaterThan(box.max.z);
  });

  it("stays above the floor however much it is dragged", () => {
    let pose = homePose(box, 45, 1.3);
    for (let i = 0; i < 50; i += 1) pose = rotate(pose, 30, -200);
    expect(eyeOf(pose).position.y).toBeGreaterThan(0);
    for (let i = 0; i < 50; i += 1) pose = rotate(pose, 30, 200);
    expect(eyeOf(pose).position.y).toBeGreaterThan(0);
  });

  it("dragging to the right turns the near side to the right", () => {
    const pose: Pose = { ...homePose(box, 45, 1.3), turn: 0 };
    // The camera goes the other way: to the left.
    expect(eyeOf(rotate(pose, 50, 0)).position.x).toBeLessThan(eyeOf(pose).position.x);
  });

  it("two fingers to the right move the model to the right", () => {
    const pose: Pose = { ...homePose(box, 45, 1.3), turn: 0 };
    expect(pan(pose, 100, 0, 0.01).anchor.x).toBeCloseTo(pose.anchor.x - 1);
    expect(pan(pose, 0, 100, 0.01).anchor.z).toBeCloseTo(pose.anchor.z - 1);
  });

  it("does not go through the model nor get lost", () => {
    let pose = homePose(box, 45, 1.3);
    for (let i = 0; i < 100; i += 1) pose = zoom(pose, 2);
    expect(pose.distance).toBeGreaterThan(0.5);
    for (let i = 0; i < 100; i += 1) pose = zoom(pose, 0.5);
    expect(pose.distance).toBeLessThan(100);
  });
});

describe("the whole model in view", () => {
  /** How far from the middle of the screen the farthest corner is: over 1 it is cut. */
  const reach = (size: { x: number; y: number; z: number }, aspect: number): number => {
    const { position: eye, target } = eyeOf(
      homePose({ min: { x: 0, y: 0, z: 0 }, max: size }, 45, aspect),
    );
    const unit = (v: number[]) => v.map((n) => n / Math.hypot(...v));
    const [ax, ay, az] = unit([target.x - eye.x, target.y - eye.y, target.z - eye.z]) as [
      number,
      number,
      number,
    ];
    const [rx, , rz] = unit([-az, 0, ax]) as [number, number, number];
    const up = [-rz * ay, rz * ax - rx * az, rx * ay] as const;
    const tan = Math.tan(Math.PI / 8);
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map(
      (i) =>
        [
          (i & 1 ? size.x : 0) - eye.x,
          (i & 2 ? size.y : 0) - eye.y,
          (i & 4 ? size.z : 0) - eye.z,
        ] as const,
    );
    return Math.max(
      ...corners.map(([x, y, z]) => {
        const deep = x * ax + y * ay + z * az;
        const side = Math.abs(x * rx + z * rz) / deep / (tan * aspect);
        const high = Math.abs(x * up[0] + y * up[1] + z * up[2]) / deep / tan;
        return Math.max(side, high);
      }),
    );
  };

  it.each([
    ["iPad upright", 820 / 1180],
    ["iPad lying down", 1180 / 820],
    ["half a screen", 0.4],
  ])("no corner is cut: %s", (_, aspect) => {
    for (const x of [1.5, 3, 6, 12, 40]) {
      for (const z of [1.5, 3, 6, 12, 40]) {
        for (const y of [2.4, 3.5, 7]) expect(reach({ x, y, z }, aspect)).toBeLessThan(1);
      }
    }
  });

  it("a very big one does not jump when it is pinched", () => {
    const far = homePose({ min: { x: 0, y: 0, z: 0 }, max: { x: 60, y: 6, z: 40 } }, 45, 0.7);
    expect(zoom(far, 1.01).distance).toBeCloseTo(far.distance / 1.01);
    expect(zoom(far, 0.5).distance).toBeCloseTo(far.distance);
  });
});

describe("inside a space", () => {
  it("stands inside, at the height of the eyes, with room around", () => {
    const pose = insidePose(L, 0, 2.4);
    expect(roomy(pose.anchor, L)).toBe(true);
    expect(pose.anchor.y).toBeCloseTo(1.6);
  });

  it("does not walk through a wall", () => {
    let pose = insidePose(L, 0, 2.4);
    for (let i = 0; i < 200; i += 1) {
      pose = zoom(rotate(pose, (i * 37) % 90, 0), i % 5 === 0 ? 0.8 : 1.3, L);
      expect(roomy(pose.anchor, L)).toBe(true);
    }
  });

  it("the head does not turn over", () => {
    let pose = insidePose(L, 0, 2.4);
    for (let i = 0; i < 100; i += 1) pose = rotate(pose, 0, 100);
    const { position, target } = eyeOf(pose);
    expect(Math.hypot(target.x - position.x, target.z - position.z)).toBeGreaterThan(0.3);
  });

  it("also works in a space too small to stand in", () => {
    const closet = [
      { x: 0, z: 0 },
      { x: 0.4, z: 0 },
      { x: 0.4, z: 0.4 },
      { x: 0, z: 0.4 },
    ];
    expect(Number.isFinite(insidePose(closet, 0, 2.4).turn)).toBe(true);
  });
});
