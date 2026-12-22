import { gapsOf, holdOf } from "@arquiagent/plan-core";
import { describe, expect, it } from "vitest";

import { layoutOf, type Project } from "../components/plan/move/layout";
import { kitchen } from "./stub-resolve";

const doc = kitchen();
const hold = holdOf(doc, "e2")!;
const flat: Project = (p) => ({ x: p.x / 10, y: p.y / 10 });

describe("manillas alrededor de una pieza", () => {
  it("las flechas van fuera de la pieza y apuntan hacia donde corre", () => {
    const { arrows, knob } = layoutOf(hold, [], flat);
    expect(arrows.map(({ at, turn }) => [Math.round(at.x), Math.round(at.y), Math.round(turn)]))
      // e2: 90 × 80 cm con centro en 400, 40 px.
      .toEqual([
        [479, 40, 90],
        [321, 40, 270],
        [400, 114, 180],
        [400, -34, 0],
      ]);
    expect(knob!.at.x).toBeGreaterThan(445);
    expect(knob!.at.y).toBeGreaterThan(80);
  });

  it("el número de una distancia corta no queda debajo de la flecha", () => {
    const gaps = gapsOf(doc, "e2");
    const { arrows, rulers } = layoutOf(hold, gaps, flat);
    expect(rulers).toHaveLength(gaps.length);
    for (const { label } of rulers) {
      for (const { at } of arrows) {
        expect(Math.hypot(label.x - at.x, label.y - at.y)).toBeGreaterThan(40);
      }
    }
  });

  it("las manillas quedan fuera de la pieza aunque su alto tape lo de atrás", () => {
    const body = { x0: 340, y0: -60, x1: 460, y1: 90 };
    const { arrows, knob, rulers } = layoutOf(hold, gapsOf(doc, "e2"), flat, body);
    for (const { x, y } of [...arrows, knob!].map(({ at }) => at)) {
      expect(x <= 318 || x >= 482 || y <= -82 || y >= 112).toBe(true);
    }
    for (const { label } of rulers) {
      for (const { at } of arrows) {
        expect(Math.hypot(label.x - at.x, label.y - at.y)).toBeGreaterThan(40);
      }
    }
  });

  it("un lado que apunta al ojo o que no se ve no lleva flecha", () => {
    const edgeOn: Project = (p) => ({ x: p.x / 10, y: 40 });
    expect(layoutOf(hold, [], edgeOn).arrows).toHaveLength(2);
    expect(layoutOf(hold, gapsOf(doc, "e2"), () => null)).toEqual({
      arrows: [],
      rulers: [],
      knob: null,
      center: null,
    });
  });

  it("un muro lleva dos flechas y no gira", () => {
    const { arrows, knob } = layoutOf(holdOf(doc, "w2")!, [], flat);
    expect(arrows).toHaveLength(2);
    expect(knob).toBeNull();
  });
});
