import { describe, expect, it } from "vitest";

import { readNeeds } from "../../../lib/library/portal/needs";
import { readRobots } from "../../../lib/library/portal/robots";
import { isProductPath } from "../../../lib/library/suppliers";

describe("requisitos", () => {
  it("lee los rótulos claros, con su frase", () => {
    const text =
      '# Horno\n- **Potencia:** 11 kW\nVoltage: 400 V\n| Cold water | 3/4" |\n| Desagüe | 50 mm |\nAgua caliente: no\nExhaust air: 200 m³/h';
    expect(readNeeds(text)).toEqual([
      { type: "power", spec: "11 kW", source: "Potencia: 11 kW" },
      { type: "power", spec: "400 V", source: "Voltage: 400 V" },
      { type: "water_cold", spec: '3/4"', source: 'Cold water: 3/4"' },
      { type: "drain", spec: "50 mm", source: "Desagüe: 50 mm" },
      { type: "exhaust", spec: "200 m³/h", source: "Exhaust air: 200 m³/h" },
    ]);
  });
  it("una casilla vacía dice que el valor es de otro modelo", () => {
    expect(readNeeds('| Agua fría | | 3/4" |')[0]?.spec).toBeNull();
  });
  it("rótulos distintos para lo mismo también se contradicen", () => {
    expect(readNeeds("Potencia: 3 kW\nPotencia eléctrica: 9 kW")).toMatchObject([
      { type: "power", spec: null, source: "Potencia: 3 kW · Potencia eléctrica: 9 kW" },
    ]);
  });
  it("si se contradice o hay varias columnas, no elige", () => {
    expect(readNeeds("Potencia: 11 kW\nPotencia: 18 kW")[0]?.spec).toBeNull();
    expect(readNeeds("| Potencia | 11 kW | 18 kW |")[0]?.spec).toBeNull();
  });
  it("no adivina: agua a secas, o una frase cualquiera", () => {
    expect(readNeeds("Agua: 3/4\nAhorra agua fría: sí\nPotente: 5 kW")).toEqual([]);
  });
});

it("respeta robots.txt", () => {
  const allowed = readRobots(
    "User-agent: otro\nDisallow: /\n\nUser-agent: *\nDisallow: /priv\nAllow: /priv/fichas\nDisallow: /*.php$\n",
  );
  const at = (path: string) => allowed(new URL(path, "https://example.com"));
  expect([at("/"), at("/priv/x"), at("/priv/fichas/1"), at("/a.php"), at("/a.php?x=1")]).toEqual([
    true,
    false,
    true,
    false,
    true,
  ]);
  expect(readRobots(null)(new URL("https://example.com/"))).toBe(true);
});

it("distingue una ficha de una lista", () => {
  const kind = (path: string) => isProductPath(new URL(path, "https://example.com"));
  expect(kind("/es/productos/horno-x")).toBe(true);
  expect(kind("/hornos/ts-49-hc")).toBe(true);
  expect(kind("/hornos")).toBe(false);
  expect(kind("/blog/horno-2024x")).toBeNull();
});
