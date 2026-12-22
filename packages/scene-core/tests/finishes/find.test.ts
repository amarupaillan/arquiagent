import { describe, expect, it } from "vitest";
import { findMaterials } from "../../src/materials.ts";

describe("findMaterials", () => {
  it.each([
    ["cerámica blanca", /^ceramica_blanca/],
    ["CERAMICAS BLANCAS 30 x 60", /^ceramica_blanca_30x60$/],
    ["cerámica blanca de 20 por 20 cm", /^ceramica_blanca_20x20$/],
    ["cerámica blanca hasta dos metros diez", /^ceramica_blanca/],
    ["seramica blanca", /^ceramica_blanca/],
    ["acero", /^acero_inoxidable$/],
    ["inox", /^acero_inoxidable$/],
    ["piso rojo", /^(gres|epoxico)_rojo/],
    ["baldosa roja", /^gres_rojo/],
    ["porselanato gris", /^porcelanato_gris/],
    ["azulejo metro", /^azulejo_metro/],
    ["muro blanco", /blanc/],
    ["concreto", /^hormigon/],
    ["madera", /^(roble|madera)/],
    ["madera oscura", /^madera_oscura$/],
    ["cielo americano", /^cielo_americano/],
    ["vidrio", /^vidrio$/],
    ["pintura gris", /^pintura_gris/],
  ])("%s", (text, first) => {
    expect(findMaterials(text)[0]).toMatch(first);
  });

  it("ranks the rest and drops what does not fit", () => {
    const found = findMaterials("cerámica blanca");
    expect(found.slice(0, 2).every((k) => k.startsWith("ceramica_blanca"))).toBe(true);
    expect(found).not.toContain("acero_inoxidable");
    expect(findMaterials("acero")).toContain("acero_galvanizado");
  });

  it("offers nothing rather than guessing", () => {
    for (const text of ["", "   ", "xyz", "de la", "mueva la campana"]) {
      expect(findMaterials(text)).toEqual([]);
    }
  });
});
