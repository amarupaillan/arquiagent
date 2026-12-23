import { describe, expect, it } from "vitest";
import { findMaterials, rankMaterials } from "../../src/materials.ts";

describe("findMaterials", () => {
  it.each([
    ["cerámica blanca", "ceramica"],
    ["CERAMICAS BLANCAS 30 x 60", "ceramica"],
    ["cerámica blanca de 20 por 20 cm", "ceramica"],
    ["cerámica blanca hasta dos metros diez", "ceramica"],
    ["seramica blanca", "ceramica"],
    ["acero", "acero-inox-304"],
    ["inox", "acero-inox-304"],
    ["acero inoxidable", "acero-inox-304"],
    ["acero inoxidable pulido", "acero-inox-pulido"],
    ["acero negro", "acero-negro"],
    ["cobre", "cobre"],
    ["cobre martillado", "cobre-martillado"],
    ["porselanato gris", "porcelanato"],
    ["porcelanato gris claro 20x20", "porcelanato"],
    ["porcelanato pulido", "porcelanato-pulido"],
    ["porcelanato símil madera", "porcelanato-madera"],
    ["gres rojo", "gres"],
    ["azulejo metro", "azulejo-metro"],
    ["azulejo subway verde", "azulejo-metro"],
    ["concreto", "hormigon-afinado"],
    ["madera", "roble"],
    ["madera oscura", "nogal"],
    ["cielo americano", "cielo-americano"],
    ["volcanita", "yeso-carton"],
    ["vidrio", "vidrio"],
    ["pintura gris", "pintura"],
    ["granito negro", "granito-negro"],
    ["granito gris", "granito-gris"],
    ["piso flotante", "piso-flotante"],
    ["flexit", "vinilico-tabla"],
    ["muro blanco", "pintura"],
  ])("%s", (text, first) => {
    expect(findMaterials(text)[0]).toBe(first);
  });

  it("ranks the rest and drops what does not fit", () => {
    const found = findMaterials("cerámica blanca");
    expect(found).not.toContain("acero-inox-304");
    expect(findMaterials("acero")).toContain("acero-galvanizado");
  });

  it("offers nothing rather than guessing", () => {
    for (const text of ["", "   ", "xyz", "de la", "mueva la campana", "gris claro", "20x20"]) {
      expect(findMaterials(text)).toEqual([]);
    }
  });

  it("does not let the size or the colour choose the family", () => {
    for (const family of ["porcelanato", "cerámica", "pintura", "epóxico", "gres", "terrazo"]) {
      const plain = rankMaterials(family)[0]!;
      for (const more of ["negro", "gris muy oscuro", "blanco 30x60", "verde de 45 por 45 cm"]) {
        expect(rankMaterials(`${family} ${more}`)[0]).toEqual(plain);
      }
    }
  });

  it("scores 3 or more only when a word of the name was said", () => {
    expect(rankMaterials("piso rojo")[0]!.score).toBeLessThan(3);
    expect(rankMaterials("porcelanato")[0]!.score).toBeGreaterThanOrEqual(3);
  });
});
