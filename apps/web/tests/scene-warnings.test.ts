import type { SolidWarning } from "@arquiagent/scene-core";
import { describe, expect, it } from "vitest";

import { readWarnings } from "../components/scene/warnings";

const crossed: SolidWarning = {
  code: "WALLS_CROSS",
  entity_ids: ["w1", "w2"],
  message: "Dos muros se cruzan. En 3D quedan uno dentro del otro.",
};
const assumed: SolidWarning = {
  code: "CEILING_ASSUMED",
  entity_ids: [],
  message: "Falta la altura del cielo. Mientras tanto se dibuja a 2,40 m.",
};

describe("avisos de la maqueta", () => {
  it("dice qué pieza elegir", () => {
    expect(readWarnings([crossed])).toEqual([
      { text: "Dos muros se cruzan. En 3D quedan uno dentro del otro.", id: "w1", assumed: false },
    ]);
  });

  it("no repite, y lo supuesto va al final", () => {
    expect(readWarnings([assumed, crossed, assumed]).map((item) => item.assumed)).toEqual([
      false,
      true,
    ]);
  });
});
