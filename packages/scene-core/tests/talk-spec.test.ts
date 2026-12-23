import { describe, expect, it } from "vitest";

import { readSpec } from "../src/talk/spec.ts";

const tile = (w: number, h = w) => ({ w, h });

describe("tiles as they are said", () => {
  it.each([
    ["porcelanato gris de 20x20", tile(200)],
    ["con palmetas de 20 x 20", tile(200)],
    ["que sea el formato 20 por 20", tile(200)],
    ["palmetas de veinte por veinte", tile(200)],
    ["porcelanato de ciento veinte por sesenta", tile(1200, 600)],
    ["porcelanato 60x120", tile(600, 1200)],
    ["porcelanato 600x600", tile(600)],
    ["porcelanato de 0,60 x 0,60", tile(600)],
    ["ceramica de 150 x 75 mm", tile(150, 75)],
    ["ceramica de 7,5 x 15 cm", tile(75, 150)],
    ["palmetas de 45", tile(450)],
    ["palmetas de 33 cm", tile(330)],
  ])("%s", (phrase, expected) => {
    expect(readSpec(phrase).tile).toEqual(expected);
  });

  it("a height is not a tile", () => {
    expect(readSpec("ceramica blanca hasta 2,10").tile).toBeUndefined();
    expect(readSpec("ceramica hasta los 2 metros").tile).toBeUndefined();
    expect(readSpec("azulejos de 2 metros de alto").tile).toBeUndefined();
  });

  it("reads the joint, its width and what was said of its colour", () => {
    expect(readSpec("con junta de 3 mm")).toMatchObject({ joint: { mm: 3 }, rest: "" });
    expect(readSpec("junta de 5")).toMatchObject({ joint: { mm: 5 } });
    expect(readSpec("sin junta")).toMatchObject({ joint: { mm: 0 } });
    expect(readSpec("fragüe".normalize("NFD").replace(/\p{Mn}/gu, "") + " negro")).toMatchObject({
      jointSaid: "negro",
    });
    const both = readSpec("porcelanato 20x20 con junta blanca de 2 mm en el piso");
    expect(both.tile).toEqual(tile(200));
    expect(both).toMatchObject({ joint: { mm: 2 }, jointSaid: "blanca" });
    expect(both.rest).toBe("porcelanato en el piso");
  });

  it("does not take the joint for a tile, nor the tile for a joint", () => {
    const spec = readSpec("porcelanato con junta de 3 y palmeta 20x20");
    expect(spec.joint).toEqual({ mm: 3 });
    expect(spec.tile).toEqual(tile(200));
  });

  it("reads how they are laid", () => {
    expect(readSpec("madera en espina de pescado").laying).toBe("herringbone");
    expect(readSpec("azulejos trabados").laying).toBe("brick");
    expect(readSpec("porcelanato en diagonal").rotation).toBe(45);
    expect(readSpec("porcelanato a 45 grados").rotation).toBe(45);
    expect(readSpec("porcelanato 45x45").rotation).toBeUndefined();
    // The brick that is a material stays in the phrase.
    expect(readSpec("muro de ladrillo")).toEqual({ rest: "muro de ladrillo" });
  });

  it("leaves the rest of the phrase as it was", () => {
    expect(readSpec("gris claro, pero con palmetas de 20x20").rest).toBe(
      "gris claro, pero con palmetas",
    );
  });
});

describe("measures that are not of a tile nor of a joint", () => {
  it.each([
    "el piso de 5 x 4 metros",
    "una zona de 2 x 3 metros",
    "muro de 20 x 300",
    "junta de 60 cm",
  ])("%s", (phrase) => {
    const spec = readSpec(phrase);
    expect(spec.tile).toBeUndefined();
    expect(spec.joint).toBeUndefined();
    expect(spec.odd).toBeDefined();
  });

  it("a gap between pieces is not a joint", () => {
    expect(readSpec("una separacion de 2 cm entre mesones").joint).toBeUndefined();
  });

  it("wider and finer go from the one that is there", () => {
    expect(readSpec("la junta mas ancha").joint).toEqual({ step: "wider" });
    expect(readSpec("junta un poco mas fina").joint).toEqual({ step: "finer" });
  });
});
