import { describe, expect, it } from "vitest";

import { aboutLight, aboutPlan, askRender } from "../../lib/understand/render-talk.ts";

describe("pedir el render", () => {
  it.each([
    "haz un render",
    "el render",
    "pase al modo render",
    "quiero ver el render de la cocina",
    "hágame el render por favor",
    "quiero ver cómo va a quedar",
  ])("«%s» abre el render", (said) => {
    expect(askRender(said)).toEqual({ kind: "open" });
  });

  it.each(["renderiza", "Renderízalo", "renderice la cocina", "¿puede renderizar?"])(
    "«%s» renderiza",
    (said) => expect(askRender(said)).toEqual({ kind: "render" }),
  );

  it.each([
    "saca una foto",
    "Sáqueme una foto",
    "tómale una foto a la cocina",
    "quiero una foto",
    "sácale otra foto",
    "haz una foto realista",
    "muéstreme una imagen hiperrealista",
  ])("«%s» saca la foto", (said) => {
    expect(askRender(said)).toEqual({ kind: "photo" });
  });

  it.each([
    "el render se ve muy oscuro",
    "quiero el render con los muros de azulejo blanco",
    "toma la foto como referencia, el muro mide 3,20",
    "saqué una foto",
    "en la foto se ve una puerta",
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

describe("cómo se ve no es una terminación", () => {
  it.each(["el render se ve muy oscuro", "más luz", "la foto quedó oscura"])("«%s»", (said) =>
    expect(aboutLight(said)).toBe(true),
  );
  it.each(["el piso más oscuro", "quiero el render con los muros blancos", "más oscuro"])(
    "«%s» sí puede serlo",
    (said) => expect(aboutLight(said)).toBe(false),
  );
});

describe("lo que no se entendió en la maqueta", () => {
  it.each(["haga la cocina más ancha", "falta una puerta", "que tenga 3 metros", "borre esto"])(
    "«%s» es del plano",
    (said) => expect(aboutPlan(said)).toBe(true),
  );
  it("con una pieza elegida, el verbo solo basta", () => {
    expect(aboutPlan("cambie")).toBe(false);
    expect(aboutPlan("cambie", true)).toBe(true);
  });
  it.each([
    "mueve la cámara a la derecha",
    "cambia la luz por una más cálida",
    "pon más luz",
    "el render se ve muy oscuro",
    "póngale más luz",
    "que se vea más bonito",
    "hola",
    "gracias",
  ])("«%s» no es del plano", (said) => expect(aboutPlan(said)).toBe(false));

  it("una cámara de frío sí es una pieza", () => {
    expect(aboutPlan("mueva la cámara de frío")).toBe(true);
  });
});
