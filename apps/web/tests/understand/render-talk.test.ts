import { describe, expect, it } from "vitest";

import {
  aboutLight,
  aboutPlan,
  askRender,
  asksPhoto,
  ordersPiece,
} from "../../lib/understand/render-talk.ts";

describe("pedir el render", () => {
  it.each([
    "haz un render",
    "el render",
    "pase al modo render",
    "quiero ver el render de la cocina",
    "hágame el render por favor",
    "quiero ver cómo va a quedar",
    "quiero ver el render de la bodega",
  ])("«%s» abre el render", (said) => {
    expect(askRender(said)).toEqual({ kind: "open" });
  });

  it.each([
    "renderiza",
    "Renderízalo",
    "renderice la cocina",
    "listo, renderiza la bodega desde aquí",
    "¿puede renderizar?",
  ])("«%s» renderiza", (said) => expect(askRender(said)).toEqual({ kind: "render" }));

  it.each([
    "saca una foto",
    "Sáqueme una foto",
    "tómale una foto a la cocina",
    "quiero una foto",
    "sácale otra foto",
    "haz una foto realista",
    "muéstreme una imagen hiperrealista",
    "listo, saca una foto",
    "ok, ahora tome la foto",
    "saca una foto desde aquí",
    "saca una foto de la bodega",
    "¿me puede sacar una foto desde la puerta, por favor?",
    "quiero que saque una foto del mesón",
    "saca una foto del piso de porcelanato",
    "saca una foto aquí",
    "dale, saca una foto",
    "está bien, saca una foto",
    "ya po, saca una foto",
    "otra foto",
    "saca una foto de la sala de ventas desde la puerta, por favor",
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
    "hazlo como en la foto",
    "sácalo de la foto",
    "creo que está en la foto",
    "hazlo como en el render",
    "saca la medida de la foto",
    "toma las medidas de la foto",
    "toma una foto del croquis",
    "toma la foto de base",
    "toma la foto de guía",
    "saca una foto y agrega un muro",
    "saca una foto de la cocina y deja los muros blancos",
    "renderiza los muros en azulejo blanco",
    "renderiza el piso de madera",
    "saca una foto de la cocina y corre el muro 20",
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
  it.each([
    "haga la cocina más ancha",
    "falta una puerta",
    "que tenga 3 metros",
    "borre esto",
    "córralo",
    "la luz libre es de 3,50",
    "el ángulo es de 45 grados",
  ])("«%s» es del plano", (said) => expect(aboutPlan(said)).toBe(true));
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
    "cambia los colores por unos más cálidos",
    "cámbiale los colores",
    "hola",
    "gracias",
  ])("«%s» no es del plano", (said) => expect(aboutPlan(said)).toBe(false));

  it("una cámara de frío sí es una pieza", () => {
    expect(aboutPlan("mueva la cámara de frío")).toBe(true);
  });

  it("con una pieza elegida, una orden no necesita nombrarla", () => {
    expect(ordersPiece("córrela 20 a la derecha")).toBe(false);
    expect(ordersPiece("córrela 20 a la derecha", true)).toBe(true);
    expect(ordersPiece("la cocina", true)).toBe(false);
    for (const said of [
      "ponla a la derecha del mesón",
      "acércala 20 a la derecha",
      "déjala a la derecha de la ventana",
    ]) {
      expect(ordersPiece(said, true)).toBe(true);
    }
  });

  it("contar cómo es algo no es una orden", () => {
    expect(ordersPiece("la puerta da a la calle")).toBe(false);
  });

  it("una foto con algo más no es una terminación", () => {
    expect(asksPhoto("saca una foto de la cocina y deja los muros blancos")).toBe(true);
    expect(asksPhoto("saca el azulejo de la foto")).toBe(false);
  });
});
