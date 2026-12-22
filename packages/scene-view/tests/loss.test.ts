import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { watchLoss } from "../src/loss.ts";

describe("the browser takes the drawing memory away", () => {
  const canvas = new EventTarget();
  let told: string[];
  let hidden = false;
  let stop: () => void;
  const lose = () => canvas.dispatchEvent(new Event("webglcontextlost"));
  const giveBack = () => canvas.dispatchEvent(new Event("webglcontextrestored"));

  beforeEach(() => {
    vi.useFakeTimers();
    told = [];
    hidden = false;
    stop = watchLoss(canvas, {
      onBack: () => told.push("draw again"),
      onStopped: (stopped) => told.push(stopped ? "stopped" : "running"),
      hidden: () => hidden,
    });
  });
  afterEach(() => {
    stop();
    vi.useRealTimers();
  });

  it("says it stopped when it does not come back", () => {
    lose();
    vi.advanceTimersByTime(1900);
    expect(told).toEqual([]);
    vi.advanceTimersByTime(200);
    expect(told).toEqual(["stopped"]);
    vi.advanceTimersByTime(60_000);
    expect(told).toEqual(["stopped"]);
  });

  it("says nothing when it comes back soon", () => {
    lose();
    vi.advanceTimersByTime(600);
    giveBack();
    vi.advanceTimersByTime(60_000);
    expect(told).toEqual(["draw again"]);
  });

  it("takes the message away when it comes back late", () => {
    lose();
    vi.advanceTimersByTime(5000);
    giveBack();
    expect(told).toEqual(["stopped", "draw again", "running"]);
  });

  it("does not count the time the app is in the background", () => {
    hidden = true;
    lose();
    vi.advanceTimersByTime(60_000);
    expect(told).toEqual([]);
    hidden = false;
    vi.advanceTimersByTime(4100);
    expect(told).toEqual(["stopped"]);
  });

  it("says nothing after the viewer is thrown away", () => {
    lose();
    stop();
    lose();
    vi.advanceTimersByTime(60_000);
    expect(told).toEqual([]);
  });
});
