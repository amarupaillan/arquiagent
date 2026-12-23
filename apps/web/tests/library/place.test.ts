import type { Op } from "@arquiagent/ops-schema";
import { apply, emptyDoc, resolveCommand } from "@arquiagent/plan-core";
import { describe, expect, it } from "vitest";

import { GENERIC } from "../../lib/library/kinds";
import { labelOf, placeProduct, whyNot } from "../../lib/library/place";
import type { Product } from "../../lib/library/types";
import { PLAN_VIEW, runCommands } from "../../lib/plans/run-command";

const wall = (id: string, a: [number, number], b: [number, number]): Op => ({
  op: "wall.add",
  id,
  a: { x: a[0], y: a[1] },
  b: { x: b[0], y: b[1] },
  thickness: 100,
  kind: "existing",
});
const room = apply(emptyDoc(), [
  wall("n", [0, 0], [4000, 0]),
  wall("e", [4000, 0], [4000, 3000]),
  wall("s", [4000, 3000], [0, 3000]),
  wall("w", [0, 3000], [0, 0]),
]);
if (!room.ok) throw new Error("recinto de prueba");

const oven: Product = {
  ...GENERIC.find((item) => item.id === "base:combi_oven")!,
  id: "11111111-1111-4111-8111-111111111111",
  name: "XEVC-0711 Combi Oven",
  brand: "Unox",
  model: "XEVC-0711",
  dims: { w: 750, d: 783, h: 843 },
  generic: false,
};
const drop = (product: Product, x: number, y: number, rotation?: number) => {
  const commands = placeProduct(room.value, product, { id: "e-1", at: { x, y }, rotation });
  const ran = runCommands(room.value, commands!, PLAN_VIEW, resolveCommand);
  if (ran.kind !== "ops") throw new Error(JSON.stringify(ran));
  return { piece: ran.doc.equipment["e-1"]!, facts: ran.doc.facts, said: ran.said };
};

describe("poner un producto en el plano", () => {
  it("cerca de un muro queda de espalda y tocándolo", () => {
    const { piece, facts, said } = drop(oven, 2000, 600);
    expect(piece).toMatchObject({
      label: "Horno combi Unox XEVC-0711",
      catalog_id: oven.id,
      provisional: false,
      footprint: { w: 750, d: 783 },
      height: 843,
      rotation: 0,
      attach: { to: { kind: "wall", wall_id: "n" } },
    });
    expect(piece.position.x).toBe(2000);
    expect(piece.position.y).toBeCloseTo(50 + 783 / 2, 0);
    expect(facts["e-1.footprint"]).toMatchObject({ source: "catalog", sure: "read" });
    expect(said).toBe(
      "Agregué: horno combi Unox XEVC-0711 (0,75 × 0,78 m). Usé «Horno combi Unox XEVC-0711» de su librería.",
    );
  });

  it("con el id de una pieza que ya está no la reemplaza: se niega", () => {
    const first = placeProduct(room.value, oven, { id: "e-1", at: { x: 2000, y: 1500 } })!;
    const ran = runCommands(room.value, [...first, ...first], PLAN_VIEW, resolveCommand);
    expect(ran.kind).toBe("error");
  });

  it("lejos de los muros, en el techo o girado a mano queda donde se soltó", () => {
    expect(drop(oven, 2000, 1500).piece.position).toEqual({ x: 2000, y: 1500 });
    expect(drop(oven, 2000, 600, 90).piece).toMatchObject({
      position: { x: 2000, y: 600 },
      rotation: 90,
    });
    const lamp: Product = { ...oven, category: "lámpara colgante", mount: "ceiling" };
    expect(drop(lamp, 2000, 600).piece).toMatchObject({
      position: { x: 2000, y: 600 },
      mount: "ceiling",
    });
  });

  it("soltado encima del muro también se apoya, por el lado de adentro", () => {
    for (const y of [60, 200, 430]) {
      const { piece } = drop(oven, 2000, y);
      expect(piece.position.y, String(y)).toBeCloseTo(50 + 783 / 2, 0);
    }
    const right = drop(oven, 3900, 1500).piece;
    expect(right.position.x).toBeCloseTo(3950 - 783 / 2, 0);
    expect(Math.abs(right.rotation)).toBe(90);
  });

  it("si no cabe contra el muro no se apoya, y el choque lo explica quien aplica", () => {
    const long: Product = { ...oven, dims: { w: 4500, d: 700, h: 900 } };
    expect(() => drop(long, 2000, 600)).toThrow(/chocaría con un muro/);
  });

  it("una pieza genérica queda provisional y con medidas supuestas", () => {
    const { piece, facts } = drop(GENERIC[0]!, 2000, 1500);
    expect(piece.provisional).toBe(true);
    expect(facts["e-1.footprint"]?.sure).toBe("assumed");
    expect(facts["e-1.height"]?.sure).toBe("assumed");
  });

  it("sin medidas, o con unas que no caben en un plano, no se pone", () => {
    const at = { id: "e-1", at: { x: 0, y: 0 } };
    expect(placeProduct(room.value, { ...oven, dims: null }, at)).toBeNull();
    expect(placeProduct(room.value, { ...oven, dims: { w: 9000, d: 1, h: 1 } }, at)).toBeNull();
  });

  it("algo muy delgado se pone con lo mínimo que se dibuja, y se nota", () => {
    const { piece, facts } = drop({ ...oven, dims: { w: 600, d: 30, h: 800 } }, 2000, 1500);
    expect(piece.footprint).toEqual({ w: 600, d: 50 });
    expect(facts["e-1.footprint"]?.sure).toBe("assumed");
    expect(facts["e-1.height"]?.sure).toBe("read");
    expect(whyNot({ ...oven, dims: { w: 9000, d: 1, h: 1 } })?.code).toBe("TOO_BIG");
    expect(whyNot({ ...oven, dims: null })?.code).toBe("NO_SIZE");
  });

  it("no se apoya en un muro que se va a botar", () => {
    const doc = structuredClone(room.value);
    doc.walls["n"]!.kind = "demolish";
    const [command] = placeProduct(doc, oven, { id: "e-1", at: { x: 2000, y: 600 } })!;
    expect(JSON.stringify(command)).not.toContain("attach");
  });

  it("todas las piezas genéricas se pueden poner", () => {
    for (const item of GENERIC) expect(drop(item, 2000, 1500).piece.label).toBe(item.name);
  });

  it("no repite el tipo en el nombre", () => {
    expect(labelOf({ ...oven, brand: null, model: null, name: "Horno combi Z" })).toBe(
      "Horno combi Z",
    );
  });
});
