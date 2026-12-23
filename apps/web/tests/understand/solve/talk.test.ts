import { describe, expect, it } from "vitest";

import { aboutFinish, cannotSee, ordersPlan } from "../../../lib/understand/solve/small-talk.ts";

describe("«no aparece»", () => {
  it.each(["No aparece", "no se ve", "todavía no se ve nada", "no lo veo por ningún lado"])(
    "«%s»",
    (said) => expect(cannotSee(said)).toBe(true),
  );
  it.each(["no aparece el horno", "no", "no me gusta", "no lo muevas"])(
    "«%s» es otra cosa",
    (said) => expect(cannotSee(said)).toBe(false),
  );
  it("un color en una superficie es de la maqueta; borrar un muro blanco, del plano", () => {
    expect(aboutFinish("los muros blancos")).toBe(true);
    expect(aboutFinish("corre la puerta")).toBe(false);
    expect(ordersPlan("borra el muro blanco")).toBe(true);
    expect(ordersPlan("cambia la cerámica por pintura")).toBe(false);
  });
});

describe("en el plano", () => {
  it.each([
    "pon un mesón de granito de 2 metros en el muro de arriba",
    "saca el muro blanco",
    "haga un vano de 90 en el muro gris",
    "abra una ventana en el muro blanco",
    "ponga un lavamanos blanco en el muro de la izquierda",
    "acepte el muro azul",
  ])("es una orden, no un color: %s", (said) => {
    expect(aboutFinish(said) && !ordersPlan(said)).toBe(false);
  });

  it.each(["los muros blancos", "pon cerámica en un muro", "pon un tono gris en los muros"])(
    "es un color: %s",
    (said) => {
      expect(aboutFinish(said) && !ordersPlan(said)).toBe(true);
    },
  );
});
