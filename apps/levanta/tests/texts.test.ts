import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { centimetres, fill, glued, metres, phrase, spoken } from "../src/logic/phrases.ts";
import { SPOKEN, TEXTS } from "../src/texts.ts";

const design = new URL("../../../docs/levanta-v2/diseno/", import.meta.url);

describe("the phrases are the ones of the design (AC-D8)", () => {
  const rows = [
    ...readFileSync(new URL("textos.md", design), "utf8").matchAll(
      /^\| `([a-z_]+\.[a-z_]+)` \| (.*?) \| .*? \| (.*?) ?\|$/gm,
    ),
  ];

  it("same keys and same words", () => {
    expect(rows.length).toBeGreaterThan(100);
    expect(TEXTS).toEqual(Object.fromEntries(rows.map(([, key, text]) => [key, text])));
  });

  it("same ones out loud", () => {
    const loud = rows.filter(([, , , voice]) => voice?.includes("🔊")).map(([, key]) => key);
    expect([...SPOKEN].sort()).toEqual(loud.sort());
  });

  it("same colours and sizes", () => {
    const read = (url: URL) => JSON.parse(readFileSync(url, "utf8")) as unknown;
    expect(read(new URL("../src/tokens.json", import.meta.url))).toEqual(
      read(new URL("tokens.json", design)),
    );
  });
});

describe("filling the gaps", () => {
  it("starts every sentence with a capital, also when it starts with a gap", () => {
    expect(
      phrase("cambio.voz", {
        referencia: "el mesón",
        muro: "el muro F",
        antes: "5,02",
        largo: "5,00",
        error_antes: 3,
        error: 1,
      }),
    ).toBe(
      "Listo, ahora uso el mesón. El muro F pasó de 5,02 a 5,00 m, y el error bajó de 3 a 1 cm.",
    );
  });

  it("does not touch what goes after a colon", () => {
    expect(phrase("sello.uso", { referencia: "el horno", largo_ref: "0,90" })).toBe(
      "Referencia: el horno, 0,90 m",
    );
  });

  it("one photo is singular", () => {
    expect(phrase("captura.numero", { n: 1 })).toBe("1 foto");
    expect(phrase("captura.numero", { n: 21 })).toBe("21 fotos");
    expect(phrase("captura.pausa_que", { n: 1, falta: "" })).toBe(
      "1 foto guardada en este teléfono.",
    );
    expect(phrase("mala.sin_espacio", { n: 1 })).toContain("la que llevas está guardada");
  });

  it("an empty gap is an error, not a hole in the phrase", () => {
    expect(() => fill("mide {largo} m")).toThrow("largo");
  });

  it("writes metres with a comma and two decimals", () => {
    expect([metres(5016), metres(900), metres(5000)]).toEqual(["5,02", "0,90", "5,00"]);
  });

  it("rounds an error up and never says 0", () => {
    expect([centimetres(0.4), centimetres(20), centimetres(20.1)]).toEqual([1, 2, 3]);
  });

  it("keeps the unit with its number", () => {
    expect(glued("≈ 5,02 m, 3 cm y 3 metros")).toBe("≈\u00a05,02\u00a0m, 3\u00a0cm y 3 metros");
  });
});

describe("what the voice reads", () => {
  it.each([
    [
      "mide unos 5,02 m, con un error de unos 3 cm.",
      "mide unos cinco coma cero dos metros, con un error de unos 3 centímetros.",
    ],
    ["0,90 m", "cero coma noventa metros"],
    ["2,40", "dos coma cuarenta"],
    ["12,34 m", "doce coma treinta y cuatro metros"],
    ["5,00 m", "cinco coma cero cero metros"],
    ["Quedaste en 42 fotos", "Quedaste en 42 fotos"],
  ])("%s", (written, said) => expect(spoken(written)).toBe(said));
});
