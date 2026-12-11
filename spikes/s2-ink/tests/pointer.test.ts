import { describe, expect, it } from "vitest";

import {
  PALM_REJECTION_WINDOW_MS,
  coalescedOf,
  predictedOf,
  routeFor,
  toPointerKind,
} from "../lib/pointer";

const idle = { penDown: false, lastPenUpAt: null };

describe("routeFor", () => {
  it("pen draws, mouse draws (desktop aid), other pointers are ignored", () => {
    expect(routeFor("pen", idle, 0)).toBe("ink");
    expect(routeFor("mouse", idle, 0)).toBe("ink");
    expect(routeFor("other", idle, 0)).toBe("ignore");
  });

  it("touch navigates when no pen is involved", () => {
    expect(routeFor("touch", idle, 0)).toBe("navigate");
  });

  it("palm rejection: touch is ignored while the pen is down", () => {
    expect(routeFor("touch", { penDown: true, lastPenUpAt: null }, 0)).toBe("ignore");
  });

  it("palm rejection: touch is ignored shortly after the pen lifts", () => {
    const lastPenUpAt = 1000;
    expect(routeFor("touch", { penDown: false, lastPenUpAt }, lastPenUpAt + 10)).toBe("ignore");
    expect(
      routeFor(
        "touch",
        { penDown: false, lastPenUpAt },
        lastPenUpAt + PALM_REJECTION_WINDOW_MS - 1,
      ),
    ).toBe("ignore");
  });

  it("touch navigates again once the palm-rejection window has passed", () => {
    const lastPenUpAt = 1000;
    expect(
      routeFor("touch", { penDown: false, lastPenUpAt }, lastPenUpAt + PALM_REJECTION_WINDOW_MS),
    ).toBe("navigate");
  });

  it("unknown pointer types map to other", () => {
    expect(toPointerKind("pen")).toBe("pen");
    expect(toPointerKind("touch")).toBe("touch");
    expect(toPointerKind("mouse")).toBe("mouse");
    expect(toPointerKind("")).toBe("other");
  });
});

describe("getCoalescedEvents fallback", () => {
  it("uses the event itself when the method is missing", () => {
    const ev = { id: 1 };
    const out = coalescedOf(ev);
    expect(out.fallback).toBe(true);
    expect(out.events).toEqual([ev]);
  });

  it("uses the event itself when the method returns an empty list", () => {
    const ev = { id: 2, getCoalescedEvents: () => [] as { id: number }[] };
    const out = coalescedOf(ev);
    expect(out.fallback).toBe(true);
    expect(out.events).toEqual([ev]);
  });

  it("uses the coalesced list when it has samples", () => {
    const samples = [{ id: 10 }, { id: 11 }, { id: 12 }];
    const ev = { id: 99, getCoalescedEvents: () => samples };
    const out = coalescedOf(ev);
    expect(out.fallback).toBe(false);
    expect(out.events).toEqual(samples);
  });

  it("predicted events default to an empty list when unsupported", () => {
    expect(predictedOf({ id: 1 })).toEqual([]);
    expect(predictedOf({ id: 1, getPredictedEvents: () => [{ id: 2 }] })).toEqual([{ id: 2 }]);
  });
});
