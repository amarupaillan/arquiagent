import { describe, expect, it } from "vitest";

import { GENERIC, kindOf, matches } from "../../lib/library/kinds";

const found = (text: string) =>
  GENERIC.filter((item) => matches(item, text)).map((item) => item.name);

describe("tipos de producto", () => {
  it("reconoce lo que se pide", () => {
    expect(kindOf("horno combi Unox 7 bandejas")).toMatchObject({
      category: "horno combi",
      family: "equipment",
    });
    expect(kindOf("mesa refrigerada")?.category).toBe("mesón refrigerado");
    expect(kindOf("mesa de comedor redonda")).toMatchObject({ family: "furniture" });
    expect(kindOf("mesa de trabajo")?.category).toBe("mesón");
    expect(kindOf("silla de madera")?.haven).toBe("Seating/Chairs");
    expect(kindOf("piso de bar")?.category).toBe("piso de bar");
    expect(kindOf("lámpara colgante")?.mount).toBe("ceiling");
    expect(kindOf("lámpara de pie")?.mount).toBe("floor");
    // Manda lo que se nombra primero, no dónde se usa.
    expect(kindOf("una silla de cocina")?.category).toBe("silla");
    expect(kindOf("lámpara para cocina")?.family).toBe("lighting");
    expect(kindOf("horno para sillas")?.category).not.toBe("silla");
    expect(kindOf("algo raro")).toBeNull();
  });

  it("busca sin importar tildes, mayúsculas, plural ni orden", () => {
    expect(found("HORNO")).toEqual(["Horno combi", "Horno de convección"]);
    expect(found("hornos")).toEqual(["Horno combi", "Horno de convección"]);
    expect(found("conveccion horno")).toEqual(["Horno de convección"]);
    expect(found("refrigeradores")).toEqual(["Refrigerador"]);
    expect(found("meson")).toEqual(["Mesón", "Mesón refrigerado"]);
    expect(found("")).toHaveLength(GENERIC.length);
    expect(found("helicoptero")).toEqual([]);
  });

  it("cada pieza genérica se dibuja con forma propia y dice que es supuesta", () => {
    for (const item of GENERIC) {
      expect(kindOf(item.name)?.category).toBe(item.category);
      expect(item).toMatchObject({ generic: true, confirmed: false });
    }
  });
});
