import { describe, expect, it } from "vitest";

import { safeNext } from "../lib/safe-next";

describe("safeNext", () => {
  it.each([
    ["/proyectos", "/proyectos"],
    ["/proyectos/abc/calibrar", "/proyectos/abc/calibrar"],
    ["/proyectos?orden=nombre#arriba", "/proyectos?orden=nombre#arriba"],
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
    // El parser de URL quita tab y saltos de línea: "/\t/x" se vuelve "//x" (otro sitio).
    ["/\t/evil.example"],
    ["/\n/evil.example"],
    ["/\r/evil.example"],
    ["/\u0000/evil.example"],
  ])("falls back for unsafe value %j", (value) => {
    expect(safeNext(value)).toBe("/proyectos");
  });

  it("never returns a value that resolves to another origin", () => {
    for (const value of ["/\t/evil.example", "/\t\\evil.example", "/ /evil.example"]) {
      const resolved = new URL(safeNext(value), "https://app.example");
      expect(resolved.origin).toBe("https://app.example");
    }
  });
});
