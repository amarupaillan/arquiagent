import { describe, expect, it } from "vitest";

import { enclosed, lassoOf } from "../../lib/ink/lasso";
import type { Pt } from "../../lib/ink/geometry";

const p = (x: number, y: number): Pt => ({ x, y });
/** Vuelta de `turn` grados, en px. */
const round = (turn: number, radius = 80): Pt[] =>
  Array.from({ length: 60 }, (_, i) => {
    const angle = ((turn * i) / 59) * (Math.PI / 180);
    return p(200 + radius * Math.cos(angle), 200 + radius * Math.sin(angle));
  });
const straight = Array.from({ length: 40 }, (_, i) => p(100 + i * 5, 100 + i));

describe("el lazo del lápiz", () => {
  it("una vuelta completa es un lazo aunque también pudiera ser arrastrar", () => {
    expect(lassoOf(round(360), true)).not.toBeNull();
  });

  it("casi cerrada basta solo donde el lápiz no arrastra nada", () => {
    expect(lassoOf(round(300), false)).not.toBeNull();
    expect(lassoOf(round(260), true)).toBeNull();
  });

  it("un arrastre, un ida y vuelta y un toque que tembló no son lazos", () => {
    for (const sure of [true, false]) {
      expect(lassoOf(straight, sure)).toBeNull();
      expect(lassoOf([...straight, ...straight.toReversed()], sure)).toBeNull();
      expect(lassoOf(round(360, 5), sure)).toBeNull();
    }
  });

  it("mide lo que quedó adentro aunque el lazo tenga un entrante", () => {
    const ell = [p(0, 0), p(50, 0), p(50, 50), p(100, 50), p(100, 100), p(0, 100)];
    expect(enclosed([p(60, 10), p(90, 10), p(90, 40), p(60, 40)], ell)).toBeCloseTo(0);
    expect(enclosed([p(10, 10), p(40, 10), p(40, 90), p(10, 90)], ell)).toBeCloseTo(1);
  });
});
