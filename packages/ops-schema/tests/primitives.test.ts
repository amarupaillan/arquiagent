import { describe, expect, it } from "vitest";

import { Id, Pt, Ref, Size } from "../src/index.ts";

describe("Id", () => {
  it("acepta un identificador no vacío", () => {
    expect(Id.safeParse("w1").success).toBe(true);
  });

  it("rechaza el identificador vacío", () => {
    expect(Id.safeParse("").success).toBe(false);
  });

  it("rechaza identificadores de más de 64 caracteres", () => {
    expect(Id.safeParse("x".repeat(65)).success).toBe(false);
  });

  it("rechaza __proto__ para proteger los diccionarios por id", () => {
    expect(Id.safeParse("__proto__").success).toBe(false);
  });
});

describe("Pt", () => {
  it("acepta coordenadas finitas en mm", () => {
    expect(Pt.safeParse({ x: 1200.5, y: -300 }).success).toBe(true);
  });

  it("rechaza NaN e infinito", () => {
    expect(Pt.safeParse({ x: Number.NaN, y: 0 }).success).toBe(false);
    expect(Pt.safeParse({ x: 0, y: Number.POSITIVE_INFINITY }).success).toBe(false);
  });

  it("rechaza coordenadas fuera de ±1 km", () => {
    expect(Pt.safeParse({ x: 1_000_001, y: 0 }).success).toBe(false);
  });

  it("rechaza claves extra", () => {
    expect(Pt.safeParse({ x: 0, y: 0, z: 0 }).success).toBe(false);
  });
});

describe("Size", () => {
  it("acepta un footprint dentro de 50 a 5000 mm", () => {
    expect(Size.safeParse({ w: 600, d: 800 }).success).toBe(true);
  });

  it("rechaza un lado menor que 50 mm", () => {
    expect(Size.safeParse({ w: 49, d: 800 }).success).toBe(false);
  });

  it("rechaza un lado mayor que 5000 mm", () => {
    expect(Size.safeParse({ w: 600, d: 5001 }).success).toBe(false);
  });
});

describe("Ref", () => {
  it.each([
    { kind: "point", at: { x: 0, y: 0 } },
    { kind: "wall_end", wall_id: "w1", end: "a" },
    { kind: "opening_edge", opening_id: "o1", edge: "start" },
    { kind: "equipment", equipment_id: "e1" },
  ])("acepta la referencia $kind", (ref) => {
    expect(Ref.safeParse(ref).success).toBe(true);
  });

  it("rechaza un extremo de muro distinto de a o b", () => {
    expect(Ref.safeParse({ kind: "wall_end", wall_id: "w1", end: "c" }).success).toBe(false);
  });

  it("rechaza un tipo de referencia desconocido", () => {
    expect(Ref.safeParse({ kind: "room", room_id: "r1" }).success).toBe(false);
  });

  it("rechaza claves extra en una referencia", () => {
    expect(Ref.safeParse({ kind: "equipment", equipment_id: "e1", extra: 1 }).success).toBe(false);
  });
});
