import { describe, expect, it } from "vitest";
import { COLOURS, colourName, colourNamed } from "../../src/colours.ts";

describe("colourNamed", () => {
  it.each([
    ["gris claro", "gris claro"],
    ["gris oscuro", "gris oscuro"],
    ["porcelanato gris claro, palmeta 20x20", "gris claro"],
    ["negra", "negro"],
    ["las paredes BLANCAS", "blanco"],
    ["blanco invierno", "blanco invierno"],
    ["azul petróleo", "azul petróleo"],
    ["azul petroleo oscuro", "azul petróleo oscuro"],
    ["verde oliva", "verde oliva"],
    ["beige", "beige"],
    ["terracota", "terracota"],
    ["grafito", "grafito"],
    ["cerámica gris muy oscura", "gris muy oscuro"],
    ["celeste muy claro", "celeste muy claro"],
    ["unas baldosas grises", "gris"],
    ["concho de vino", "concho de vino"],
  ])("%s", (text, name) => {
    expect(colourNamed(text)?.name).toBe(name);
    expect(colourNamed(text)?.hex).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("orders the tones of one colour", () => {
    const light = (text: string) => Number.parseInt(colourNamed(text)!.hex.slice(3, 5), 16);
    for (const base of ["gris", "azul", "verde oliva", "terracota"]) {
      const tones = ["muy oscuro", "oscuro", "", "claro", "muy claro"].map((t) =>
        light(`${base} ${t}`),
      );
      expect(tones).toEqual([...tones].sort((a, b) => a - b));
      expect(new Set(tones).size).toBe(5);
    }
  });

  it("finds nothing where there is no colour", () => {
    for (const text of ["", "porcelanato", "claro que sí", "mueva la campana", "cobre", "madera"]) {
      expect(colourNamed(text)).toBeUndefined();
    }
  });
});

describe("colourName", () => {
  it("gives back the name of every colour of the list", () => {
    for (const { name, hex } of COLOURS) {
      expect(colourName(hex)).toBe(name);
      expect(colourNamed(name)).toEqual({ name, hex });
    }
  });
  it("names the nearest one", () => {
    expect(colourName("#c0c2c2")).toBe("gris claro");
    expect(colourName("#ffffff")).toBe("blanco");
    expect(colourName("#000000")).toBe("negro");
  });
});
