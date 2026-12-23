import { describe, expect, it } from "vitest";
import { rankReferences } from "../src/index.ts";
import { expectCode, kitchen, reference } from "./kitchen.ts";

const everything = ["long_measure", "equipment_label", "letter_sheet"];

describe("AC-B7 which reference to use", () => {
  it("orders by the error each leaves in the room, not by what it is", () => {
    const { ranked, ask } = rankReferences(kitchen(), [
      reference("laser", 279, { kind: "laser" }),
      reference("oven", 900, { kind: "spec_sheet", source: { url: "https://example.com/f.pdf" } }),
      reference("counter", 2400, { kind: "known" }),
    ]);
    expect(ranked.map(({ id }) => id)).toEqual(["counter", "oven", "laser"]);
    expect(ranked.map(({ error_mm }) => Math.round(error_mm))).toEqual([10, 28, 90]);
    expect(ranked[0]?.room_mm).toBeCloseTo(5000, 6);
    expect(ask).toEqual([]);
  });

  it("says what limits each one", () => {
    const { ranked } = rankReferences(kitchen(), [
      reference("a", 900, { real_error_mm: 1 }),
      reference("b", 900, { real_error_mm: 20 }),
    ]);
    expect(ranked.map(({ id, limited_by }) => [id, limited_by])).toEqual([
      ["a", "scan"],
      ["b", "real_size"],
    ]);
  });

  it("puts usual sizes last, and still asks for something real", () => {
    const door = reference("door", 2000, { kind: "typical" });
    expect(rankReferences(kitchen(), [door]).ask).toEqual(everything);
    const { ranked, ask } = rankReferences(kitchen(), [door, reference("a", 300)]);
    expect(ranked.map(({ id, provisional }) => [id, provisional])).toEqual([
      ["a", false],
      ["door", true],
    ]);
    expect(ask).toEqual([]);
  });

  it("leaves out what cannot give a scale, and says what to ask for", () => {
    const useless = [
      reference("no", 900, { status: "rejected" }),
      reference("top", 2700, { kind: "ceiling" }),
      reference("dot", 900, { b: { x: 0.005, y: 0, z: 0 } }),
    ];
    expect(rankReferences(kitchen(), useless)).toEqual({ ranked: [], ask: everything });
    expect(rankReferences(kitchen(), [])).toEqual({ ranked: [], ask: everything });
  });

  it("AC-B10 refuses a broken geometry and repeated ids", () => {
    expectCode(() => rankReferences({ ...kitchen(), corners: [] }, []), "INVALID_GEOMETRY");
    const twice = [reference("a", 900), reference("a", 900)];
    expectCode(() => rankReferences(kitchen(), twice), "REPEATED_ID", ["a"]);
  });
});
