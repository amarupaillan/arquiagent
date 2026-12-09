import { describe, expect, it } from "vitest";

import { detectRooms, emptyDoc } from "../src/index.ts";
import { build, pt, squareDoc } from "./helpers.ts";

describe("detectRooms", () => {
  it("un cuadrado de 3000 mm de lado es un recinto de 9 m²", () => {
    const rooms = detectRooms(squareDoc(3000));
    expect(rooms).toHaveLength(1);
    expect(rooms[0]?.area_mm2).toBeCloseTo(9_000_000, 3);
    expect(rooms[0]?.area_m2).toBeCloseTo(9, 9);
  });

  it("devuelve los muros que forman el contorno, ordenados", () => {
    expect(detectRooms(squareDoc())[0]?.boundary_wall_ids).toEqual(["w1", "w2", "w3", "w4"]);
  });

  it("el polígono va en sentido antihorario", () => {
    const polygon = detectRooms(squareDoc())[0]?.polygon ?? [];
    expect(polygon).toHaveLength(4);
    const area = polygon.reduce((sum, p, i) => {
      const q = polygon[(i + 1) % polygon.length];
      return sum + (p.x * (q?.y ?? 0) - (q?.x ?? 0) * p.y);
    }, 0);
    expect(area).toBeGreaterThan(0);
  });

  it("una cadena abierta no forma recinto", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(3000, 0), thickness: 150 },
      { op: "wall.add", id: "w2", a: pt(3000, 0), b: pt(3000, 3000), thickness: 150 },
      { op: "wall.add", id: "w3", a: pt(3000, 3000), b: pt(0, 3000), thickness: 150 },
    ]);
    expect(detectRooms(doc)).toEqual([]);
  });

  it("dos recintos que comparten un muro dan dos caras acotadas", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(3000, 0), thickness: 150 },
      { op: "wall.add", id: "w2", a: pt(3000, 0), b: pt(3000, 3000), thickness: 150 },
      { op: "wall.add", id: "w3", a: pt(3000, 3000), b: pt(0, 3000), thickness: 150 },
      { op: "wall.add", id: "w4", a: pt(0, 3000), b: pt(0, 0), thickness: 150 },
      { op: "wall.add", id: "w5", a: pt(3000, 0), b: pt(6000, 0), thickness: 150 },
      { op: "wall.add", id: "w6", a: pt(6000, 0), b: pt(6000, 3000), thickness: 150 },
      { op: "wall.add", id: "w7", a: pt(6000, 3000), b: pt(3000, 3000), thickness: 150 },
    ]);
    const rooms = detectRooms(doc);
    expect(rooms).toHaveLength(2);
    expect(rooms.map((r) => r.area_mm2)).toEqual([9_000_000, 9_000_000]);
  });

  it("un recinto en L tiene el área de la L (no de su rectángulo)", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(4000, 0), thickness: 150 },
      { op: "wall.add", id: "w2", a: pt(4000, 0), b: pt(4000, 2000), thickness: 150 },
      { op: "wall.add", id: "w3", a: pt(4000, 2000), b: pt(2000, 2000), thickness: 150 },
      { op: "wall.add", id: "w4", a: pt(2000, 2000), b: pt(2000, 4000), thickness: 150 },
      { op: "wall.add", id: "w5", a: pt(2000, 4000), b: pt(0, 4000), thickness: 150 },
      { op: "wall.add", id: "w6", a: pt(0, 4000), b: pt(0, 0), thickness: 150 },
    ]);
    const rooms = detectRooms(doc);
    expect(rooms).toHaveLength(1);
    expect(rooms[0]?.area_mm2).toBeCloseTo(12_000_000, 3);
  });

  it("deriva el id de los muros del contorno y el nombre por orden, sin guardarlos", () => {
    const rooms = detectRooms(squareDoc());
    expect(rooms[0]).toMatchObject({ id: "R:w1|w2|w3|w4", name: "Recinto 1" });
    expect(emptyDoc().walls).toEqual({});
  });

  it("no muta el documento", () => {
    const doc = squareDoc();
    const before = JSON.stringify(doc);
    detectRooms(doc);
    expect(JSON.stringify(doc)).toBe(before);
  });

  // DECISIÓN PENDIENTE DE CONFIRMACIÓN DEL DUEÑO: excluir muros demolish del contorno.
  it("un muro demolish no forma contorno: sin él no hay recinto", () => {
    const doc = squareDoc();
    const demolished = build([{ op: "wall.mark_demolish", id: "w1" }], doc);
    expect(detectRooms(demolished)).toEqual([]);
  });

  // PENDIENTE (2026-12-09): uniones en T no resueltas en W10. Sin nodo en el centro
  // de w1/w3, el divisor w5 no parte el recinto. El resultado correcto sería 2 recintos
  // de 4,5 m² cada uno. Se deja en skip para no fijar el resultado incorrecto.
  it.skip("PENDIENTE: un muro que termina en T debería partir el recinto en dos", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(3000, 0), thickness: 150 },
      { op: "wall.add", id: "w2", a: pt(3000, 0), b: pt(3000, 3000), thickness: 150 },
      { op: "wall.add", id: "w3", a: pt(3000, 3000), b: pt(0, 3000), thickness: 150 },
      { op: "wall.add", id: "w4", a: pt(0, 3000), b: pt(0, 0), thickness: 150 },
      { op: "wall.add", id: "w5", a: pt(1500, 0), b: pt(1500, 3000), thickness: 150 },
    ]);
    const rooms = detectRooms(doc);
    expect(rooms).toHaveLength(2);
    expect(rooms.map((r) => r.area_mm2)).toEqual([4_500_000, 4_500_000]);
  });

  it("un documento vacío no tiene recintos", () => {
    expect(detectRooms(emptyDoc())).toEqual([]);
  });
});
