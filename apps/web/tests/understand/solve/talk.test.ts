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
