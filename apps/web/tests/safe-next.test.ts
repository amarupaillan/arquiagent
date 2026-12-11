import { describe, expect, it } from "vitest";

import { sameOriginRedirect, safeNext } from "../lib/safe-next";

// Rutas que el parser de URL convierte en "//sitio" (otro origen): caracteres de control que quita,
// y segmentos "." y ".." que resuelve ("/.//x" queda "//x").
const OPEN_REDIRECTS = [
  "/\t/evil.example",
  "/\n/evil.example",
  "/\r/evil.example",
  "/\u0000/evil.example",
  "/.//evil.example",
  "/..//evil.example",
  "/%2e//evil.example",
  "/%2E%2E//evil.example",
  "/a/..//evil.example",
  "/././/evil.example/ingresar",
];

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
  ])("falls back for unsafe value %j", (value) => {
    expect(safeNext(value)).toBe("/proyectos");
  });

  it.each(OPEN_REDIRECTS)(
    "falls back for %j, which the URL parser turns into //evil.example",
    (value) => {
      expect(safeNext(value)).toBe("/proyectos");
    },
  );

  it("never returns a value that resolves to another origin", () => {
    for (const value of [...OPEN_REDIRECTS, "/\t\\evil.example", "/ /evil.example"]) {
      const next = safeNext(value);
      expect(next.startsWith("//")).toBe(false);
      expect(new URL(next, "https://app.example").origin).toBe("https://app.example");
    }
  });
});

describe("sameOriginRedirect", () => {
  it("builds the internal URL on the request origin", () => {
    expect(sameOriginRedirect("/proyectos/abc", "https://app.example").href).toBe(
      "https://app.example/proyectos/abc",
    );
  });

  it.each(OPEN_REDIRECTS)("stays on the request origin for %j", (value) => {
    expect(sameOriginRedirect(value, "https://app.example").href).toBe(
      "https://app.example/proyectos",
    );
  });
});
