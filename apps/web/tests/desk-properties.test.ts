import { describe, expect, it } from "vitest";

import { readField } from "../components/plan/measure-input";

describe("casilla de medidas en centímetros", () => {
  it.each([
    ["90", 1400, 900],
    ["120", 900, 1200],
    ["1,20", 900, 1200],
    ["1.2 m", 900, 1200],
    ["5,5", 150, 55],
    ["37,5", 600, 375],
    ["1200", 900, 1200],
    ["1,5", 45, 15],
    ["5", 900, 50],
    ["10", 2000, 100],
    ["3", 3500, 30],
  ])("«%s» donde había %i mm son %i mm", (text, current, mm) => {
    expect(readField(text, current)).toBe(mm);
  });
  it("lo que no es una medida no se aplica", () => {
    for (const text of ["", "hola", "-3", "0"]) expect(readField(text, 900)).toBeNull();
    expect(readField("80", null)).toBe(800);
  });
});
