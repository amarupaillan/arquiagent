import { readPlan } from "@arquiagent/plan-contract";
import { clearLengthsOf, interiorRooms, planDrawing, pointInPolygon } from "@arquiagent/plan-core";
import { describe, expect, it } from "vitest";

import { planFromSurvey } from "../../lib/surveys/convert.ts";
import { readResult, type SurveyResult } from "../../lib/surveys/result.ts";
import { box, ele } from "./fixture.ts";

const REF = "44444444-4444-4444-8444-444444444444";
const made = (result: SurveyResult) => {
  const plan = planFromSurvey(result, "Cocina", REF);
  if (!plan.ok) throw new Error(plan.message);
  return plan;
};

describe("de lo medido al plano", () => {
  it("cada muro conserva su medida interior exacta, y el plano se puede volver a leer", () => {
    const { doc, left } = made(ele());
    expect(left).toEqual([]);
    expect(readPlan(doc).ok).toBe(true);
    const lengths = Object.keys(doc.walls).map((id) => Math.round(clearLengthsOf(doc, id)[0] ?? 0));
    expect(lengths).toEqual([4000, 3000, 1500, 2000, 2500, 5000]);
    expect(interiorRooms(doc)[0]?.area_m2).toBeCloseTo(17, 5);
  });

  it("no sale espejado: arriba en la obra es arriba en la pantalla", () => {
    const { doc } = made(ele());
    const polygon = interiorRooms(doc)[0]?.polygon ?? [];
    // El brazo corto de la L está abajo a la derecha; la esquina que falta, arriba a la derecha.
    expect(pointInPolygon({ x: 4500, y: -500 }, polygon)).toBe(true);
    expect(pointInPolygon({ x: 4500, y: -3500 }, polygon)).toBe(false);
  });

  it("puertas y ventanas quedan a la distancia medida desde la esquina interior", () => {
    const { doc } = made(ele());
    const [ventana, puerta] = planDrawing(doc).openings;
    const xs = (gap: readonly { x: number }[]) => gap.map((p) => Math.round(p.x));
    expect(Math.min(...xs(ventana?.gap ?? []))).toBe(700);
    expect(Math.max(...xs(ventana?.gap ?? []))).toBe(1900);
    // El muro 6 va de derecha a izquierda: los 30 cm se cuentan desde la esquina derecha.
    expect(Math.max(...xs(puerta?.gap ?? []))).toBe(4700);
    expect(doc.openings.o1).toMatchObject({ type: "window", sill: 1050, head: 2050 });
    expect(doc.openings.o2).toMatchObject({ type: "door", hinge: "end", swing: "left" });
  });

  it("la puerta abre hacia adentro", () => {
    const { doc } = made(ele());
    const polygon = interiorRooms(doc)[0]?.polygon ?? [];
    const arc = planDrawing(doc).openings.find((item) => item.id === "o2")?.arcs[0];
    const open = arc?.from;
    expect(open && pointInPolygon({ x: open.x, y: open.y }, polygon)).toBe(true);
  });

  it("dice qué se midió, con qué, y qué se supuso", () => {
    const { doc } = made({ ...ele(), espesor: null });
    const ref = `levanta:${REF}`;
    expect(doc.facts["w1.length"]).toEqual({
      source: "survey",
      sure: "verified",
      error_mm: 2,
      ref,
    });
    expect(doc.facts["w3.length"]).toMatchObject({ sure: "verified", error_mm: 5 });
    expect(doc.facts["w4.length"]).toEqual({ source: "survey", sure: "assumed", ref });
    expect(doc.facts["o1.head"]?.sure).toBe("assumed");
    expect(doc.facts["o2.head"]?.sure).toBe("verified");
    expect(doc.facts["o2.sill"]).toBeUndefined();
    expect(doc.walls.w1?.thickness).toBe(150);
    expect(doc.facts["w1.thickness"]).toEqual({ source: "default", sure: "assumed", ref });
  });

  it("una medida que no calza con el dibujo no queda como comprobada", () => {
    const result = ele();
    result.muros[0] = { mm: 4060, con: "laser" };
    expect(made(result).doc.facts["w1.length"]?.sure).toBe("assumed");
  });

  it("sin altura no inventa el cielo", () => {
    const { doc } = made({ ...ele(), altura: null });
    expect(doc.level).toEqual({});
    expect(doc.facts["level.ceiling_h"]).toBeUndefined();
  });

  it("nombra el recinto en un punto de adentro, también en una L", () => {
    const { doc } = made(ele());
    const space = doc.spaces.r1;
    expect(space?.name).toBe("Cocina");
    expect(space && pointInPolygon(space.anchor, interiorRooms(doc)[0]?.polygon ?? [])).toBe(true);
  });

  it("acepta dos muros en línea y una esquina que no es recta", () => {
    const line: SurveyResult = {
      ...box(4000, 3000),
      puntos: [
        [0, 0],
        [0, 3000],
        [1500, 3000],
        [4000, 3000],
        [4600, 0],
      ],
      muros: [3000, 1500, 2500, 3059, 4600].map((mm) => ({ mm })),
    };
    expect(interiorRooms(made(line).doc)[0]?.area_m2).toBeCloseTo(12.9, 5);
  });

  it("lo que no cabe en un plano queda fuera y se dice", () => {
    const result = ele();
    const [ventana] = result.vanos;
    if (!ventana) throw new Error("sin ventana");
    result.vanos.push({ ...ventana, muro: 0, ancho: { mm: 200 } }); // muy angosta
    result.vanos.push({ ...ventana, muro: 2, desde: { mm: 1000 } }); // se sale del muro
    result.vanos.push({ ...ventana, muro: 4, alto: { mm: 3000 } }); // pasa el cielo
    result.altura = { mm: 900 };
    const { doc, left } = made({ ...result, altura: { mm: 2600 } });
    expect(Object.keys(doc.openings)).toHaveLength(2);
    expect(left).toHaveLength(3);
    expect(left[0]).toContain("ventana del muro 1");
  });

  it.each([100, 150, 200, 350])("un tabique de %i mm que entra conserva su ancho", (front) => {
    const right = 2000 + front;
    const tabique: SurveyResult = {
      ...box(4000, 3000),
      espesor: { mm: 200, con: "laser" },
      puntos: [
        [0, 0],
        [0, 3000],
        [2000, 3000],
        [2000, 2000],
        [right, 2000],
        [right, 3000],
        [4000, 3000],
        [4000, 0],
      ],
      muros: [3000, 2000, 1000, front, 1000, 4000 - right, 3000, 4000].map((mm) => ({ mm })),
    };
    const { doc, left } = made(tabique);
    expect(left).toEqual([]);
    expect(interiorRooms(doc)[0]?.area_m2).toBeCloseTo(12 - front / 1000, 5);
    expect(doc.walls.w3?.thickness).toBe(front / 2);
    expect(doc.walls.w1?.thickness).toBe(200);
  });

  it("una puerta casi pegada a una esquina que entra queda fuera, con su razón", () => {
    const result = ele();
    const [, puerta] = result.vanos;
    if (!puerta) throw new Error("sin puerta");
    result.vanos = [{ ...puerta, muro: 2, desde: { mm: 550 }, ancho: { mm: 900 } }];
    expect(made(result).left).toEqual([expect.stringContaining("esquina que entra")]);
  });

  it("si el plano no puede devolver las medidas, no se hace", () => {
    // Dos caras a 5 mm: no hay muro que quepa entre ellas.
    const rendija: SurveyResult = {
      ...box(4000, 3000),
      puntos: [
        [0, 0],
        [0, 3000],
        [2000, 3000],
        [2000, 2000],
        [2005, 2000],
        [2005, 3000],
        [4000, 3000],
        [4000, 0],
      ],
      muros: Array.from({ length: 8 }, () => ({ mm: 1000 })),
    };
    expect(planFromSurvey(rendija, "Cocina", REF).ok).toBe(false);
  });
});

describe("lo que llega de Levanta no se da por bueno", () => {
  it("acepta una medición completa", () => {
    expect(readResult(ele())).toEqual(ele());
  });
  it.each([
    ["nada", null],
    ["la forma vacía de las pruebas de la base", { puntos: [] }],
    ["menos muros que esquinas", { ...ele(), muros: ele().muros.slice(1) }],
    ["un vano en un muro que no existe", { ...ele(), vanos: [{ ...ele().vanos[0], muro: 9 }] }],
    ["un número imposible", { ...ele(), altura: { mm: -3 } }],
    ["las esquinas al revés", { ...ele(), puntos: [...ele().puntos].reverse() }],
    [
      "muros que se cruzan",
      {
        ...box(1, 1),
        puntos: [
          [0, 0],
          [4000, 3000],
          [4000, 0],
          [0, 3000],
        ],
      },
    ],
  ])("rechaza %s", (_name, raw) => {
    expect(readResult(raw)).toBeNull();
  });
});
