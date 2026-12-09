import { describe, expect, it } from "vitest";

import { safeNext } from "../lib/safe-next";

describe("safeNext", () => {
  it.each([
    ["/proyectos", "/proyectos"],
    ["/proyectos/abc/calibrar", "/proyectos/abc/calibrar"],
  ])("keeps internal path %s", (value, expected) => {
    expect(safeNext(value)).toBe(expected);
  });

  it.each([
    ["https://evil.example/phish"],
    ["//evil.example"],
    ["/\\evil.example"],
    ["proyectos"],
    [""],
    [null],
  ])("falls back for unsafe value %j", (value) => {
    expect(safeNext(value)).toBe("/proyectos");
  });
});
