import { describe, expect, it } from "vitest";
import { type Aim, follow, type MotionSample, readSample } from "../src/logic/motion.ts";

const upright = { x: 0, y: -9.8, z: 0 };
const still = { x: 0, y: 0, z: 0 };
const run = (samples: MotionSample[]) =>
  samples.reduce<Aim | null>((aim, sample) => follow(aim, sample), null);

describe("reading the sensors", () => {
  // The top of the phone turning left as seen from above, 30 degrees per second, phone upright.
  const own = { x: 0, y: 0, z: 0 };
  it("knows that each phone gives the axes in another order", () => {
    const event = {
      acceleration: own,
      accelerationIncludingGravity: upright,
      rotationRate: { alpha: 1, beta: 2, gamma: 3 },
    };
    expect(readSample("ios", event, 0)?.rate).toEqual({ x: 3, y: 2, z: 1 });
    expect(readSample("android", event, 0)?.rate).toEqual({ x: 1, y: 2, z: 3 });
  });
  it("takes the person's own movement out of gravity", () => {
    const event = {
      acceleration: { x: 2, y: 0, z: 0 },
      accelerationIncludingGravity: { x: 2, y: -9.8, z: 0 },
      rotationRate: { alpha: 0, beta: 0, gamma: 0 },
    };
    expect(readSample("ios", event, 0)?.down).toEqual(upright);
  });
  it("says nothing without a gyroscope or in free fall", () => {
    const event = { acceleration: null, accelerationIncludingGravity: upright, rotationRate: null };
    expect(readSample("android", event, 0)).toBeNull();
    expect(
      readSample(
        "ios",
        {
          ...event,
          accelerationIncludingGravity: own,
          rotationRate: { alpha: 0, beta: 0, gamma: 0 },
        },
        0,
      ),
    ).toBeNull();
  });
});

describe("where the camera looks", () => {
  it("at the wall when upright and at the floor when flat", () => {
    expect(run([{ down: upright, rate: still, at: 0 }])?.below).toBeCloseTo(0);
    expect(run([{ down: { x: 0, y: 0, z: -9.8 }, rate: still, at: 0 }])?.below).toBeCloseTo(90);
    expect(run([{ down: { x: 0, y: -1, z: -1 }, rate: still, at: 0 }])?.below).toBeCloseTo(45);
  });

  const turning = (y: number, down = upright, seconds = 3): MotionSample[] =>
    [...Array(seconds * 10 + 1).keys()].map((i) => ({ down, rate: { x: 0, y, z: 0 }, at: i / 10 }));

  it("adds up a turn: to the right grows, to the left shrinks", () => {
    // Around its own upright axis, a positive rate is to the left (right hand rule).
    expect(run(turning(-30))?.heading).toBeCloseTo(90);
    expect(run(turning(30))?.heading).toBeCloseTo(270);
  });

  it("tilting towards the floor is not turning", () => {
    const samples = turning(0).map((sample) => ({ ...sample, rate: { x: -30, y: 0, z: 0 } }));
    const aim = run(samples);
    expect(aim?.heading).toBeCloseTo(0);
    expect(aim?.speed).toBeCloseTo(30);
  });

  it("loses the thread after a gap instead of making up how much it turned", () => {
    const aim = run([{ down: upright, rate: still, at: 0 }]);
    expect(follow(aim, { down: upright, rate: still, at: 1.5 })).toBeNull();
    expect(follow(aim, { down: upright, rate: still, at: 0.5 })).not.toBeNull();
  });
});
