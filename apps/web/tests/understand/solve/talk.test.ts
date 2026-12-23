import { emptyScene, finishTalk, type SceneOp } from "@arquiagent/scene-core";
import { describe, expect, it } from "vitest";

import {
  aboutFeeling,
  aboutFinish,
  agrees,
  cannotSee,
  ordersPlan,
} from "../../../lib/understand/solve/small-talk.ts";
import { talkFinish } from "../../../lib/understand/solve/tiles.ts";
import { kitchen } from "../fixture.ts";

const doc = kitchen();
const put = (target: string, material: string, up_to_z?: number): SceneOp => ({
  op: "finish.set",
  target,
  finish: { material, ...(up_to_z ? { up_to_z } : {}) },
});
const talk = (said: string, last: SceneOp[] | null = null) =>
  talkFinish(said, {
    last,
    read: (phrase) => finishTalk(phrase, { plan: doc, scene: emptyScene("p"), space: "r1" }),
  });

describe("conformidad y «no aparece»", () => {
  it.each(["Ok", "ya", "Ya, perfecto, gracias", "sí", "Así está bien"])(
    "«%s» no pide nada",
    (said) => expect(agrees(said)).toBe(true),
  );
  it.each(["ok, corre el mesón", "ya no", "bien a la izquierda", "sí, pero más ancho", ""])(
    "«%s» no es solo un sí",
    (said) => expect(agrees(said)).toBe(false),
  );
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
    expect(aboutFeeling("algo más claro")).toBe(true);
    expect(aboutFeeling("pintura más clara")).toBe(false);
  });
});

describe("color y formato", () => {
  it("cambiar el formato conserva el color, el lugar y la altura", () => {
    expect(talk("que sea de 20x20", [put("w1:left", "ceramica_blanca_30x60", 2100)])).toEqual({
      kind: "ops",
      ops: [put("w1:left", "ceramica_blanca_20x20", 2100)],
      said: "Cerámica blanca 20 × 20.",
    });
  });

  it("lo que no existe no se cambia por otra cosa sin decirlo", () => {
    const got = talk("gris claro, pero con palmetas de 20x20 en los muros");
    if (got?.kind !== "question") throw new Error("lo puso sin preguntar");
    expect(got.text).toBe("No tengo palmetas de color gris de 20 × 20. Lo más parecido:");
    expect(got.options[0]).toEqual({
      label: "Cerámica gris 30 × 60 (mismo color, de 30 × 60)",
      ops: [put("r1:walls", "ceramica_gris_30x60")],
    });
  });

  it("tampoco un color que no tenemos", () => {
    const got = talk("terrazo azul en el piso");
    expect(got).toMatchObject({ kind: "question" });
    expect(got?.kind === "question" && got.text).toContain("color azul");
  });

  it("una medida de otra cosa no es una palmeta", () => {
    expect(talk("agrega un pilar de 20x20")).toBeUndefined();
    expect(talk("un pilar de 20x20", [put("r1:walls", "ceramica_blanca_30x60")])).toBeUndefined();
  });

  it("si solo falta dónde, lo pregunta con una opción por superficie", () => {
    const got = talk("porcelanato gris");
    expect(got?.kind === "question" && got.options.map(({ label }) => label)).toEqual([
      "En los muros",
      "En el piso",
      "En el cielo",
    ]);
  });
});

describe("lo que no es de la última cerámica", () => {
  const last = [put("r1:walls", "ceramica_blanca_30x60")];

  it.each([
    "cámbiela de 30x60 a 20x20",
    "no de 30x60, de 20x20",
    "que sea de 20x20 en vez de 30x60",
  ])("con dos medidas vale la nueva: %s", (said) => {
    expect(talk(said, last)).toMatchObject({
      kind: "ops",
      ops: [{ finish: { material: "ceramica_blanca_20x20" } }],
    });
  });

  it.each(["cerámica de 30x60 no, de 20x20", "cambia la cerámica de 20x20 por una de 30x60"])(
    "con dos medidas nunca pone la que se cambia: %s",
    (said) => {
      const was = said.includes("por una") ? "ceramica_blanca_20x20" : "ceramica_blanca_30x60";
      const got = talk(said, [put("r1:walls", was)]);
      if (got?.kind === "ops") expect(JSON.stringify(got.ops)).not.toContain(was);
    },
  );

  it.each([
    "un muro de 20 x 20",
    "un tablero de 30x60",
    "agregue un muro de 15x300",
    "una freidora de 40x60",
    "agrega un sillón de 60x60",
    "un basurero de 20x20",
  ])("una medida de otra cosa no es una palmeta: %s", (said) => {
    expect(talk(said, last)).toBeUndefined();
  });

  it("un material dicho manda sobre «que se vea»", () => {
    const got = finishTalk("mesón de acero inoxidable", {
      plan: doc,
      scene: emptyScene("p"),
      space: "r1",
    });
    expect(talk("mesón de acero inoxidable, que se vea limpio")?.kind).toBe(got?.kind);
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
