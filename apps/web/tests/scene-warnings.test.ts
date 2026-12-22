import type { SolidWarning } from "@arquiagent/scene-core";
import { describe, expect, it } from "vitest";

import { readWarnings } from "../components/scene/warnings";

const crossed: SolidWarning = {
  code: "WALLS_CROSS",
  entity_ids: ["w1", "w2"],
  message: "Los muros w1 y w2 se cruzan. En 3D quedan uno dentro del otro.",
};
const assumed: SolidWarning = {
  code: "CEILING_ASSUMED",
  entity_ids: [],
  message: "Falta la altura del cielo. Mientras tanto se dibuja a 2,40 m.",
};

describe("avisos de la maqueta", () => {
  it("no muestra identificadores y dice qué pieza elegir", () => {
    expect(readWarnings([crossed])).toEqual([
      { text: "Los muros se cruzan. En 3D quedan uno dentro del otro.", id: "w1", assumed: false },
    ]);
  });

  it("deja una palabra igual a un identificador ajeno", () => {
    const door = {
      ...crossed,
      entity_ids: ["o1"],
      message: "La puerta o1 no cabe y no se dibuja.",
    };
    expect(readWarnings([door])[0]?.text).toBe("La puerta no cabe y no se dibuja.");
  });

  it("no repite, y lo supuesto va al final", () => {
    expect(readWarnings([assumed, crossed, assumed]).map((item) => item.assumed)).toEqual([
      false,
      true,
    ]);
  });
});
