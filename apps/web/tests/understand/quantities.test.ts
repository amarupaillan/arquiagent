import { describe, expect, it } from "vitest";

import { type Quantity, readingsMm, tokenize, toMm } from "../../lib/understand/quantities.ts";
import { typicalSize } from "../../lib/understand/sizes.ts";

const only = (said: string): Quantity => {
  const found = tokenize(said).filter((token) => token.kind === "quantity");
  expect(found).toHaveLength(1);
  return found[0] as Quantity;
};

describe("números sin unidad", () => {
  it.each<[string, number | null]>([
    ["10", 100],
    ["50", 500],
    ["99", 990],
    ["12,5", 125],
    ["1,20", 1200],
    ["0,5", 500],
    ["1.200", 1200],
    ["400", 400],
    ["700", 700],
    // Lo que puede ser cm o mm, o cm o m, se pregunta.
    ["5", null],
    ["100", null],
    ["150", null],
    ["300", null],
    ["301", null],
    ["350", null],
    ["10,500", null],
    ["10,50", null],
    ["dos y medio", null],
    ["de metro veinte", 1200],
    ["metro cincuenta y cinco", 1550],
  ])("al correr algo, %s", (said, mm) => {
    expect(toMm(only(said))).toBe(mm);
  });

  it.each<[string, Parameters<typeof typicalSize>, number | null]>([
    ["300", ["equipment", "width"], null],
    ["250", ["equipment", "width"], null],
    ["120", ["equipment", "width"], 1200],
    ["700", ["equipment", "width"], 700],
    ["2", ["equipment", "width"], 2000],
    ["300", ["equipment", "depth"], 300],
    ["70", ["equipment", "depth"], 700],
    ["90", ["opening", "width"], 900],
    ["300", ["opening", "width"], null],
    ["110", ["opening", "sill"], 1100],
    ["20", ["wall", "thickness"], 200],
    ["150", ["wall", "thickness"], 150],
    ["50", ["wall", "thickness"], null],
    ["35", ["soffit", "drop"], 350],
    ["240", ["space", "height"], 2400],
    ["3", ["space", "height"], 3000],
  ])("como medida, %s en %j", (said, kind, mm) => {
    expect(toMm(only(said), { typical: typicalSize(...kind) })).toBe(mm);
  });

  it("con unidad vale lo que dice, salvo tres decimales en cm o mm", () => {
    expect(toMm(only("10,5 m"))).toBe(10_500);
    expect(toMm(only("300 cm"))).toBe(3000);
    expect(toMm(only("1,200 mm"))).toBeNull();
  });

  it("si él ya enseñó la unidad, manda ella", () => {
    expect(toMm(only("50"), { taught: "mm" })).toBe(50);
    expect(toMm(only("300"), { taught: "cm" })).toBe(3000);
    expect(toMm(only("50 cm"), { taught: "mm" })).toBe(500);
  });

  it("las lecturas posibles, una por unidad", () => {
    expect(readingsMm(only("300"))).toEqual([300, 3000]);
    expect(readingsMm(only("5"))).toEqual([50, 5000]);
    expect(readingsMm(only("10,500"))).toEqual([105, 10_500]);
    expect(readingsMm(only("50"), typicalSize("wall", "thickness"))).toEqual([50, 500]);
    expect(readingsMm(only("un metro cinco"))).toEqual([1050, 1500]);
  });
});
