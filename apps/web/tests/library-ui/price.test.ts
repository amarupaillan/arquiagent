import { describe, expect, it } from "vitest";

import { estimateText, priceText } from "../../components/library/say";
import { isFinding, modelsText } from "../../components/library/supplier-say";
import type { Estimate } from "../../lib/library/price";
import type { ModelsRun } from "../../lib/library/portal/agent/runs";

const estimate: Estimate = {
  basis: "similar",
  currency: "CLP",
  tax: "net",
  low: 4190000,
  typical: 4580000,
  high: 4890000,
  offers: [],
};

describe("decir un precio", () => {
  it("dice si trae IVA, y que el de afuera es de afuera", () => {
    const price = { amount: 1190000, currency: "CLP", quote: "" } as const;
    expect(priceText({ ...price, vat: "included" })).toBe("$1.190.000, con IVA");
    expect(priceText({ ...price, vat: "unknown" })).toBe("$1.190.000, no dice si trae IVA");
    expect(priceText({ ...price, currency: "USD", amount: 12345.5, vat: "unknown" })).toBe(
      "US$ 12.346, precio de afuera",
    );
  });

  it("no hace pasar un equipo parecido por el mismo", () => {
    const similar = estimateText(estimate);
    expect(similar).toMatchObject({
      amount: "Cerca de $4.580.000 + IVA",
      range: "Entre $4.190.000 y $4.890.000",
    });
    expect(similar.note).toContain("parecidos, no este mismo");
    const exact = estimateText({
      ...estimate,
      basis: "model",
      low: 1,
      high: 1,
      tax: "as_published",
    });
    expect(exact.range).toBeNull();
    expect(exact.note).toContain("no dicen si trae IVA");
    expect(exact.amount).not.toContain("IVA");
  });
});

describe("contar cómo le fue al buscar 3D", () => {
  const run: ModelsRun = {
    id: "1",
    site: "x.com",
    said: "horno",
    whole: false,
    more: false,
    step: "done",
    codeUntil: null,
    result: { added: [], completed: [], repeated: [], failed: [] },
    problem: null,
  };
  const item = { id: "a", name: "A", ready: true };

  it("distingue lo nuevo, lo completado, lo repetido y lo que falló", () => {
    expect(modelsText(run).text).toContain("No encontré");
    const result = { added: [item, item], completed: [item], repeated: [item], failed: ["B"] };
    expect(modelsText({ ...run, result })).toEqual({
      tone: "doubt",
      text: "Agregué 2 equipos con su 3D, por confirmar. A 1 equipo que ya estaba le puse su 3D. 1 ya estaba completo. No pude bajar B.",
    });
  });

  it("sigue preguntando mientras espera el código", () => {
    expect(isFinding({ ...run, step: "code" })).toBe(true);
    expect(isFinding(run)).toBe(false);
    expect(isFinding(null)).toBe(false);
  });
});
