import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { glossaryFor } from "../../lib/understand/glossary.ts";

const ROOT = resolve(import.meta.dirname, "../../../../knowledge");

describe("glosario", () => {
  it("trae solo lo que está escrito", async () => {
    const lines = await glossaryFor(["N.P.T. +0.15", "SHAFT", "PROYECCION CAMPANA", "K23"], ROOT);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain("nivel de piso terminado");
    expect(lines[1]).toContain("ducto vertical");
    expect(lines[2]).toContain("arriba");
  });

  it("una sigla dentro de otra palabra no cuenta, y sin nada escrito no agrega nada", async () => {
    expect(await glossaryFor(["COCINA CALIENTE", "ACCESO", "LOCKER"], ROOT)).toEqual([]);
    expect(await glossaryFor([], ROOT)).toEqual([]);
  });

  it("una sigla exige mayúsculas; una palabra, no", async () => {
    expect(
      await glossaryFor(["Medidas segun lo indicado", "ac", "MEDIDAS SEGUN LO INDICADO"], ROOT),
    ).toEqual([]);
    expect(await glossaryFor(["AC"], ROOT)).toHaveLength(1);
    expect(await glossaryFor(["C.I. 60x60", "npt"], ROOT)).toEqual([
      expect.stringContaining("cámara de inspección"),
    ]);
    expect(await glossaryFor(["Shaft", "Baño María"], ROOT)).toHaveLength(2);
  });
});
