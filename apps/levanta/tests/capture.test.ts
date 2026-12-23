import { describe, expect, it } from "vitest";
import { type Event, next, PACE, ready, type Shooting, shouldShoot } from "../src/logic/capture.ts";
import { MAX_PHOTOS } from "../src/logic/coverage.ts";
import type { Aim } from "../src/logic/motion.ts";

const aim = (speed: number): Aim => ({ heading: 0, below: 0, speed, at: 0 });
const after = (...events: Event[]): Shooting => events.reduce(next, ready);
const started = after({ type: "start", now: 0, photos: 0 });

describe("when to take a photo (AC-D2)", () => {
  it("by itself, once the phone is still", () => {
    expect(shouldShoot(started, aim(5), PACE.every)).toBe(true);
    expect(shouldShoot(started, aim(5), PACE.every - 1)).toBe(false);
  });
  it("waits while the phone turns, but not forever", () => {
    expect(shouldShoot(started, aim(80), PACE.every)).toBe(false);
    expect(shouldShoot(started, aim(80), PACE.patience)).toBe(true);
  });
  it("keeps going on a phone without a gyroscope", () => {
    expect(shouldShoot(started, null, PACE.every)).toBe(true);
  });
  it("one at a time", () => {
    const busy = next(started, { type: "shoot", now: 2_000 });
    expect(shouldShoot(busy, aim(0), 99_000)).toBe(false);
    expect(shouldShoot(next(busy, { type: "missed" }), aim(0), 99_000)).toBe(true);
  });
  it("not before starting nor on pause, and it goes on from the pause", () => {
    expect(shouldShoot(ready, aim(0), 99_000)).toBe(false);
    const paused = next(started, { type: "stop", why: "person" });
    expect(shouldShoot(paused, aim(0), 99_000)).toBe(false);
    expect(shouldShoot(next(paused, { type: "start", now: 5_000, photos: 3 }), aim(0), 9_000)).toBe(
      true,
    );
  });
  it("stops by itself at the most photos, and does not start again", () => {
    expect(next(started, { type: "kept", photos: MAX_PHOTOS - 1 }).running).toBe(true);
    expect(next(started, { type: "kept", photos: MAX_PHOTOS })).toMatchObject({
      running: false,
      stop: "full",
    });
    expect(after({ type: "start", now: 0, photos: MAX_PHOTOS })).toMatchObject({
      running: false,
      stop: "full",
    });
  });
});

describe("the notice about a bad photo", () => {
  const bad = (flaw: "blurry" | "dark" | "same", now: number): Event => ({
    type: "discarded",
    flaw,
    now,
  });

  it("goes away after three seconds", () => {
    const state = next(started, bad("blurry", 1_000));
    expect(state.notice?.flaw).toBe("blurry");
    expect(next(state, { type: "tick", now: 3_999 }).notice).not.toBeNull();
    expect(next(state, { type: "tick", now: 4_000 }).notice).toBeNull();
  });
  it("darkness stays until a photo comes out well", () => {
    const state = next(started, bad("dark", 1_000));
    expect(next(state, { type: "tick", now: 60_000 }).notice?.flaw).toBe("dark");
    expect(next(state, { type: "kept", photos: 1 }).notice).toBeNull();
  });
  it("«Esa ya la tengo» only after three in a row", () => {
    const two = [bad("same", 1), bad("same", 2)].reduce(next, started);
    expect(two.notice).toBeNull();
    expect(next(two, bad("same", 3)).notice?.flaw).toBe("same");
    expect(next(next(two, { type: "kept", photos: 1 }), bad("same", 4)).notice).toBeNull();
  });
  it("a photo that arrives late does not say anything on pause", () => {
    const paused = next(next(started, { type: "shoot", now: 1 }), { type: "stop", why: "person" });
    expect(next(paused, bad("blurry", 2)).notice).toBeNull();
  });
});

describe("how long a notice stays", () => {
  const after = (flaw: "blurry" | "dark") =>
    [
      { type: "start", now: 0, photos: 0 } as const,
      { type: "shoot", now: 1_200 } as const,
      { type: "discarded", flaw, now: 1_300 } as const,
      { type: "shoot", now: 2_400 } as const,
      { type: "kept", photos: 1 } as const,
    ].reduce(next, ready);

  it("three seconds, though the next photo comes out well: there has to be time to read it", () => {
    expect(after("blurry").notice?.flaw).toBe("blurry");
    expect(next(after("blurry"), { type: "tick", now: 4_299 }).notice).not.toBeNull();
    expect(next(after("blurry"), { type: "tick", now: 4_300 }).notice).toBeNull();
  });
  it("the one about the light goes away with the first good photo", () => {
    expect(after("dark").notice).toBeNull();
  });
});
