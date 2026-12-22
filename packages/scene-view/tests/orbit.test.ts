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
