import { describe, expect, it } from "vitest";

import { suggestLesson } from "../../lib/corrections/lesson.ts";
import { correction, moveBy, ORG_B } from "./fixture.ts";

const toStreet = (said: string, more = {}) =>
  correction(said, { wrong: "vocabulary", right: moveBy("down"), ...more });
const THREE = [
  toStreet("córrela 50 hacia la calle"),
  toStreet("tírala 20 pa la calle"),
  toStreet("muévela un metro a la calle"),
];

describe("suggestLesson", () => {
  it("tres veces la misma palabra corregida al mismo lado: propone recordarla", () => {
    expect(suggestLesson(THREE)).toEqual({
      text: "Cuando dice «calle», quiere decir hacia abajo.",
      correction_ids: THREE.map((item) => item.id),
    });
  });

  it("con dos, con sentidos distintos o repetida la misma, no propone nada", () => {
    expect(suggestLesson(THREE.slice(0, 2))).toBeNull();
    const other = toStreet("a la calle 30", { right: moveBy("left") });
    expect(suggestLesson([...THREE.slice(0, 2), other])).toBeNull();
    expect(suggestLesson([THREE[0]!, THREE[0]!, THREE[1]!])).toBeNull();
  });

  it("no mezcla errores distintos ni organizaciones", () => {
    const [a, b, c] = THREE;
    expect(suggestLesson([a!, b!, { ...c!, wrong: "direction" }])).toBeNull();
    expect(suggestLesson([a!, b!, { ...c!, org_id: ORG_B }])).toBeNull();
  });

  it("no culpa a las palabras corrientes ni a lo que se aceptó", () => {
    const plain = ["córrela 50 a la derecha", "córrela 20 a la derecha", "mueve 30 a la derecha"];
    expect(suggestLesson(plain.map((said) => toStreet(said)))).toBeNull();
    expect(
      suggestLesson(THREE.map((item) => ({ ...item, outcome: "accepted" as const }))),
    ).toBeNull();
  });

  it("aprende la unidad en que habla", () => {
    const unit = (value: number) =>
      correction(`córrela ${value} a la derecha`, {
        wrong: "unit",
        understood: moveBy("right", value * 10),
        right: moveBy("right", value),
      });
    expect(suggestLesson([unit(50), unit(120), unit(200)])?.text).toBe(
      "Cuando dice un número sin unidad, son milímetros.",
    );
    const spelled = correction("córrela 50 cm a la derecha", {
      wrong: "unit",
      right: moveBy("right", 50),
    });
    expect(suggestLesson([unit(50), unit(120), spelled])).toBeNull();
  });

  it("no vuelve a proponer lo que ya sabe", () => {
    expect(suggestLesson(THREE, ["Cuando dice «calle», quiere decir hacia abajo."])).toBeNull();
  });
});
