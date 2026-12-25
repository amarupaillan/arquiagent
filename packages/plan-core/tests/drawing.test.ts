import type { Equipment, Opening } from "@arquiagent/ops-schema";
import { describe, expect, it } from "vitest";

import { convexOverlap, type Point } from "../src/geometry.ts";
import { type Doc, type Drawing, emptyDoc, planDrawing, validate } from "../src/index.ts";
import { isOverhead } from "../src/labels.ts";
import { floorOf } from "../src/norms/pieces.ts";

function wall(doc: Doc, id: string, a: Point, b: Point, thickness = 150): void {
  doc.walls[id] = { id, a, b, thickness, kind: "existing" };
}

/** Cocina de 3500 y bodega de 2500 bajo los mismos muros largos, separadas por un tabique. */
function twoRooms(): Doc {
  const doc = emptyDoc();
  wall(doc, "top", { x: 0, y: 0 }, { x: 6230, y: 0 });
  wall(doc, "right", { x: 6230, y: 0 }, { x: 6230, y: 3650 });
  wall(doc, "bottom", { x: 6230, y: 3650 }, { x: 0, y: 3650 });
  wall(doc, "left", { x: 0, y: 3650 }, { x: 0, y: 0 });
  wall(doc, "mid", { x: 3615, y: 0 }, { x: 3615, y: 3650 }, 80);
  return doc;
}

function opening(doc: Doc, item: Opening): void {
  doc.openings[item.id] = item;
}

function equipment(
  doc: Doc,
  id: string,
  label: string,
  box: [number, number, number, number],
): void {
  const [x, y, w, d] = box;
  doc.equipment[id] = {
    id,
    label,
    position: { x: x + w / 2, y: y + d / 2 },
    rotation: 0,
    footprint: { w, d },
    provisional: true,
  } as Equipment;
}

const inside = (p: Point, room: Drawing["rooms"][number]): boolean => {
  const xs = room.polygon.map((q) => q.x);
  const ys = room.polygon.map((q) => q.y);
  return (
    p.x > Math.min(...xs) && p.x < Math.max(...xs) && p.y > Math.min(...ys) && p.y < Math.max(...ys)
  );
};
const middle = (dim: Drawing["dims"][number]): Point => ({
  x: (dim.line_a.x + dim.line_b.x) / 2,
  y: (dim.line_a.y + dim.line_b.y) / 2,
});
const labelBox = (item: Drawing["equipment"][number]): Point[] => {
  const w = Math.max(...item.text.lines.map((line) => line.length)) * item.text.size * 0.5;
  const h = item.text.lines.length * item.text.size * 1.15;
  const { x, y } = item.text.at;
  return [
    { x: x - w / 2, y: y - h / 2 },
    { x: x + w / 2, y: y - h / 2 },
    { x: x + w / 2, y: y + h / 2 },
    { x: x - w / 2, y: y + h / 2 },
  ];
};

describe("cotas automáticas", () => {
  it("acota por fuera los muros exteriores, aunque dos recintos compartan el muro", () => {
    const { dims, rooms } = planDrawing(twoRooms());
    expect(rooms).toHaveLength(2);
    expect(dims.map((dim) => Math.round(dim.value)).sort((a, b) => a - b)).toEqual([
      2500, 3500, 3500, 3500,
    ]);
    for (const dim of dims) {
      expect(rooms.some((room) => inside(middle(dim), room))).toBe(false);
    }
  });

  it("acota la puerta de un tabique por el lado contrario al que abre", () => {
    const doc = twoRooms();
    opening(doc, {
      id: "door",
      wall_id: "mid",
      offset: 475,
      width: 800,
      type: "door",
      swing: "left",
    } as Opening);
    const { dims, openings, rooms } = planDrawing(doc);
    const chain = dims.filter((dim) => rooms.some((room) => inside(middle(dim), room)));
    expect(chain.map((dim) => Math.round(dim.value)).sort((a, b) => a - b)).toEqual([
      400, 800, 2300,
    ]);
    const leaf = openings[0]?.arcs[0]?.from as Point;
    const swept = rooms.find((room) => inside(leaf, room));
    expect(swept).toBeDefined();
    for (const dim of chain) expect(inside(middle(dim), swept as never)).toBe(false);
  });
});

describe("cotas de un tabique con equipos", () => {
  it("se van al recinto despejado, aunque la puerta abra hacia él", () => {
    const doc = twoRooms();
    opening(doc, {
      id: "door",
      wall_id: "mid",
      offset: 475,
      width: 800,
      type: "door",
      swing: "right",
    } as Opening);
    const side = (): string[] => {
      const { dims, rooms } = planDrawing(doc);
      const chain = dims.filter((dim) => rooms.some((room) => inside(middle(dim), room)));
      return [...new Set(chain.map((dim) => (middle(dim).x < 3615 ? "cocina" : "bodega")))];
    };
    const free = side();
    expect(free).toHaveLength(1);
    const x = free[0] === "cocina" ? 2675 : 3655;
    equipment(doc, "a", "Cocina 6 q.", [x, 75, 900, 800]);
    expect(side()).toEqual([free[0] === "cocina" ? "bodega" : "cocina"]);
  });
});

describe("nombres de los equipos", () => {
  it("pone el nombre al centro si el equipo está solo", () => {
    const doc = twoRooms();
    equipment(doc, "a", "Refrigerador", [200, 200, 900, 800]);
    const [item] = planDrawing(doc).equipment;
    expect(item?.text.at).toEqual(item?.center);
    expect(item?.overhead).toBe(false);
  });

  it("separa el nombre de la campana de lo que tiene debajo", () => {
    const doc = twoRooms();
    equipment(doc, "a_meson", "Mesón acero inoxidable", [75, 75, 2400, 700]);
    equipment(doc, "b_cocina", "Cocina 6 q.", [2575, 75, 900, 800]);
    equipment(doc, "c_campana", "Campana", [1075, 75, 2500, 1200]);
    const items = planDrawing(doc).equipment;
    const hood = items.find((item) => item.id === "c_campana");
    expect(hood?.overhead).toBe(true);
    for (const item of items) {
      for (const other of items) {
        if (item.id < other.id) expect(convexOverlap(labelBox(item), labelBox(other))).toBe(false);
      }
      if (item.id !== "c_campana") {
        expect(convexOverlap(labelBox(hood as never), item.polygon)).toBe(false);
      }
    }
  });

  it("corre el nombre del mesón cuando tiene un lavaplatos encima", () => {
    const doc = twoRooms();
    equipment(doc, "a_meson", "Mesón", [75, 75, 2400, 700]);
    equipment(doc, "b_lava", "Lavaplatos", [900, 150, 700, 500]);
    const [counter, sink] = planDrawing(doc).equipment;
    expect(
      convexOverlap(labelBox(counter as never), (sink as never as { polygon: Point[] }).polygon),
    ).toBe(false);
    expect(sink?.text.at).toEqual(sink?.center);
  });
});

describe("equipos uno sobre otro", () => {
  const codes = (doc: Doc): string[] =>
    validate(doc, { minAisleMm: 1 })
      .map((warning) => warning.code)
      .filter((code) => code !== "AISLE_TOO_NARROW");

  it("una campana sobre la cocina no es un choque", () => {
    const doc = twoRooms();
    equipment(doc, "cocina", "Cocina 6 q.", [1000, 75, 900, 800]);
    equipment(doc, "campana", "CAMPANA", [900, 75, 1100, 1000]);
    expect(codes(doc)).toEqual([]);
  });

  it("un lavaplatos dentro de un mesón tampoco", () => {
    const doc = twoRooms();
    equipment(doc, "meson", "Mesón", [75, 75, 2400, 700]);
    equipment(doc, "lavaplatos", "Lavaplatos", [900, 75, 700, 600]);
    expect(codes(doc)).toEqual([]);
  });

  it("dos equipos de piso encimados sí", () => {
    const doc = twoRooms();
    equipment(doc, "cocina", "Cocina 6 q.", [1000, 75, 900, 800]);
    equipment(doc, "freidora", "Freidora", [1700, 75, 600, 800]);
    expect(codes(doc)).toEqual(["EQUIPMENT_OVERLAP"]);
  });

  it("una campana no tapa la puerta que tiene debajo", () => {
    const doc = twoRooms();
    opening(doc, {
      id: "door",
      wall_id: "top",
      offset: 1000,
      width: 900,
      type: "door",
      swing: "left",
    } as Opening);
    equipment(doc, "campana", "Campana", [1000, 70, 900, 800]);
    expect(codes(doc)).toEqual(["EQUIPMENT_WALL_CLASH"]);
    equipment(doc, "freidora", "Freidora", [1000, 70, 900, 800]);
    expect(codes(doc)).toContain("DOOR_BLOCKED_BY_EQUIPMENT");
  });

  it("un mesón apoyado en el muro, cruzado frente a la puerta, la tapa", () => {
    const doc = twoRooms();
    opening(doc, {
      id: "door",
      wall_id: "top",
      offset: 1000,
      width: 900,
      type: "door",
      swing: "left",
    } as Opening);
    // Toca la cara interior del muro: no está metido en él, pero igual no se puede pasar.
    equipment(doc, "meson", "Mesón", [400, 75, 1900, 700]);
    expect(codes(doc)).toEqual(["DOOR_BLOCKED_BY_EQUIPMENT"]);
  });

  it("un equipo al lado de la puerta no la tapa", () => {
    const doc = twoRooms();
    opening(doc, {
      id: "door",
      wall_id: "top",
      offset: 1000,
      width: 900,
      type: "door",
      swing: "left",
    } as Opening);
    equipment(doc, "meson", "Mesón", [1900, 75, 600, 700]);
    expect(codes(doc)).toEqual([]);
  });

  it("solo cuelga lo que de verdad va en altura", () => {
    const hanging = [
      "Campana",
      "CAMPANA 2,50 x 1,10",
      "Repisa",
      "Mueble aéreo",
      "Mueble mural",
      "Mural",
      "Estante colgante",
      "Extractor",
      "Extractor de aire",
      "Extractor de cocina",
      "Extractor 1,20 x 0,80",
    ];
    const standing = [
      "Mesón mural",
      "Lavamanos mural",
      "Extractor de jugos",
      "Extractor de cítricos",
      "Cocina",
      "Mesón",
    ];
    expect(hanging.filter((label) => !isOverhead(label))).toEqual([]);
    expect(standing.filter((label) => isOverhead(label))).toEqual([]);
  });
});

describe("mobiliario del comedor", () => {
  it("una silla se dibuja sin su nombre y no angosta los pasos", () => {
    const doc = twoRooms();
    equipment(doc, "e1", "Horno", [600, 600, 800, 800]);
    equipment(doc, "f1", "Silla", [2400, 800, 430, 300]);
    (doc.equipment.f1 as Equipment).group = "furniture";
    const drawn = planDrawing(doc).equipment;
    expect(drawn.map((item) => [item.id, item.label])).toEqual([
      ["e1", "Horno"],
      ["f1", ""],
    ]);
    expect(floorOf(doc).pieces.map((item) => item.id)).toEqual(["e1"]);
    doc.facts["f1.label"] = { source: "import", sure: "assumed" };
    expect(planDrawing(doc).equipment[1]?.label).toBe("Silla");
  });
});
