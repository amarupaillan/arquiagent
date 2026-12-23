import { describe, expect, it } from "vitest";
import { press, readMeasure, typedMetres } from "../src/logic/measure.ts";

describe("reading a measure (AC-D6)", () => {
  it.each([
    ["2,40", 2400, false],
    ["2.40 m", 2400, false],
    ["2,4", 2400, false],
    ["240 cm", 2400, false],
    ["240cm", 2400, false],
    ["2400 mm", 2400, false],
    ["2 metros", 2000, false],
    ["240", 2400, true],
    ["2400", 2400, true],
    ["5", 5000, true],
    ["19", 19000, true],
    ["20", 200, true],
    ["999", 9990, true],
    ["1000", 1000, true],
    [" 3,402 ", 3402, false],
    ["0,05", 50, false],
    ["60", 600, true],
    ["60,0", 60000, false],
  ])("«%s» is %d mm", (text, mm, guessed) => expect(readMeasure(text)).toEqual({ mm, guessed }));

  it.each([
    ["", "empty"],
    ["   ", "empty"],
    ["0", "range"],
    ["0,04", "range"],
    ["60,1", "range"],
    ["61000", "range"],
    ["dos", "unreadable"],
    ["-2,4", "unreadable"],
    ["2,4,1", "unreadable"],
    ["2,40 kg", "unreadable"],
    ["1e3", "unreadable"],
  ])("«%s» is not a measure: %s", (text, error) => expect(readMeasure(text)).toEqual({ error }));
});

describe("the keypad", () => {
  const type = (...keys: string[]) => keys.reduce(press, "");
  it("writes and deletes", () => {
    expect(type("2", ",", "4", "0")).toBe("2,40");
    expect(type("2", ",", "4", "borrar", "borrar")).toBe("2");
    expect(type("borrar")).toBe("");
  });
  it("takes one comma, and puts the zero before it", () => {
    expect(type(",", "9", ",", "0")).toBe("0,90");
  });
  it("does not take more digits than a measure has", () => {
    expect(type("2", ",", "4", "0", "00")).toBe("2,40");
    expect(type("1", "2", "3", "4", "5", "6", "7")).toBe("123456");
  });
});

describe("a number that was already written", () => {
  it.each([50, 900, 2_345, 5_020, 24_000, 60_000])("%i mm is read back the same", (mm) => {
    expect(readMeasure(typedMetres(mm))).toEqual({ mm, guessed: false });
  });
});
