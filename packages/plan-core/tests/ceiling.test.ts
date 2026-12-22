import type { Op } from "@arquiagent/ops-schema";
import { describe, expect, it } from "vitest";

import { ceilingHeightAt, emptyDoc } from "../src/index.ts";
import { build, fixture, pt } from "./helpers.ts";

describe("ceilingHeightAt", () => {
  it("sin nada dicho no inventa una altura; con `level`, vale en todo el plano", () => {
    expect(ceilingHeightAt(emptyDoc(), pt(0, 0))).toBeUndefined();
    expect(ceilingHeightAt(fixture("cocina-simple"), pt(2500, 2000))).toBe(2400);
  });

  it("cielo inclinado: sube hacia +y, que es hacia abajo en la pantalla", () => {
    const doc = fixture("cocina-en-l");
    expect(ceilingHeightAt(doc, pt(1000, 0))).toBe(2400);
    expect(ceilingHeightAt(doc, pt(1000, 2250))).toBeCloseTo(2800, 6);
    expect(ceilingHeightAt(doc, pt(1000, 4500))).toBeCloseTo(3200, 6);
    // La bodega tiene su propio cielo plano y afuera vale la altura general.
    expect(ceilingHeightAt(doc, pt(4800, 1300))).toBe(2500);
    expect(ceilingHeightAt(doc, pt(5000, 4000))).toBe(2600);
  });

  it("bóveda: la flecha de 900 sobre 3600 sube al centro y es simétrica", () => {
    const doc = fixture("comedor-boveda");
    const at = (y: number) => ceilingHeightAt(doc, pt(3000, y)) as number;
    expect(at(0)).toBe(2400);
    expect(at(1800)).toBeCloseTo(3300, 6);
    expect(at(3600)).toBe(2400);
    expect(at(600)).toBeCloseTo(at(3000), 6);
    // Radio 2250 con centro a 1050 de altura.
    expect(at(600)).toBeCloseTo(1050 + Math.sqrt(2250 ** 2 - 1200 ** 2), 6);
  });

  it("un bulge positivo baja y un tramo curvo inclinado pasa por sus dos extremos", () => {
    const profile = (points: { u: number; h: number; bulge?: number }[]): Op => ({
      op: "ceiling.add",
      polygon: [pt(0, 0), pt(4000, 0), pt(4000, 1000), pt(0, 1000)],
      shape: { kind: "profile", origin: pt(0, 0), dir_deg: 0, points },
    });
    const sag = build([
      profile([
        { u: 0, h: 3000, bulge: 0.2 },
        { u: 4000, h: 3000 },
      ]),
    ]);
    expect(ceilingHeightAt(sag, pt(2000, 500))).toBeCloseTo(2600, 6);
    const slope = build([
      profile([
        { u: 0, h: 2400, bulge: -0.2 },
        { u: 4000, h: 3000 },
      ]),
    ]);
    expect(ceilingHeightAt(slope, pt(0.1, 500))).toBeCloseTo(2400, 0);
    expect(ceilingHeightAt(slope, pt(3999.9, 500))).toBeCloseTo(3000, 0);
    expect(ceilingHeightAt(slope, pt(2000, 500))).toBeGreaterThan(2700);
  });

  it("un escalón vale desde donde empieza, y fuera de los puntos se mantiene la altura", () => {
    const doc = build([
      {
        op: "ceiling.add",
        polygon: [pt(-500, 0), pt(4000, 0), pt(4000, 1000), pt(-500, 1000)],
        shape: {
          kind: "profile",
          origin: pt(0, 0),
          dir_deg: 0,
          points: [
            { u: 0, h: 2400 },
            { u: 1000, h: 2400 },
            { u: 1000, h: 2700 },
            { u: 3000, h: 2700 },
          ],
        },
      },
    ]);
    const at = (x: number) => ceilingHeightAt(doc, pt(x, 500));
    expect([at(-400), at(999), at(1000), at(3900)]).toEqual([2400, 2400, 2700, 2700]);
  });

  it("la zona manda sobre el recinto, y la más chica sobre la más grande", () => {
    const zone = (x: number, side: number, h: number): Op => ({
      op: "ceiling.add",
      polygon: [pt(x, 1000), pt(x + side, 1000), pt(x + side, 1000 + side), pt(x, 1000 + side)],
      shape: { kind: "flat", h },
    });
    const doc = build([zone(500, 2000, 2300), zone(600, 500, 2200)], fixture("cocina-en-l"));
    expect(ceilingHeightAt(doc, pt(700, 1100))).toBe(2200);
    expect(ceilingHeightAt(doc, pt(2000, 2000))).toBe(2300);
    expect(ceilingHeightAt(doc, pt(1000, 4500))).toBeCloseTo(3200, 6);
  });
});
