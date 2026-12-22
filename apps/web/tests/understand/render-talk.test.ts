import { describe, expect, it } from "vitest";

import { aboutPlan, askRender } from "../../lib/understand/render-talk.ts";

describe("pedir el render", () => {
  it.each([
    "renderiza",
    "Renderízalo",
    "renderizar",
    "haz un render",
    "quiero ver el render de la cocina",
    "hágame el render por favor",
    "muéstreme una imagen hiperrealista",
    "quiero ver cómo va a quedar",
  ])("«%s» abre el render", (said) => {
    expect(askRender(said)).toEqual({ kind: "open" });
  });

  it.each([
    "saca una foto",
    "Sáqueme una foto",
    "tómale una foto a la cocina",
    "quiero una foto",
    "sácale otra foto",
    "haz una foto realista",
  ])("«%s» saca la foto", (said) => {
    expect(askRender(said)).toEqual({ kind: "photo" });
  });

  it.each([
    "agrega un muro",
    "saca el muro del fondo",
    "saque la ventana",
    "no quiero render todavía",
    "le mando una foto del croquis",
    "como sale en la foto del croquis",
    "agrega un muro y renderiza",
    "el piso de porcelanato",
    "mueva la cocina 20 a la derecha",
  ])("«%s» no es un render", (said) => {
    expect(askRender(said)).toBeNull();
  });
});

describe("lo que no se entendió en la maqueta", () => {
  it.each(["haga la cocina más ancha", "falta una puerta", "que tenga 3 metros", "borre esto"])(
    "«%s» es del plano",
    (said) => expect(aboutPlan(said)).toBe(true),
  );
  it.each(["póngale más luz", "que se vea más bonito", "hola", "gracias"])(
    "«%s» no es del plano",
    (said) => expect(aboutPlan(said)).toBe(false),
  );
});
