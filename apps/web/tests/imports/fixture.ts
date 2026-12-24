import type { Reading } from "../../lib/imports/contract";

/** Lo que contesta el lector por una cocina de 4 × 3 m dibujada a 1:50 (10 mm por unidad). */
export function reading(over: Partial<Reading> = {}): Reading {
  const wall = (id: string, a: [number, number], b: [number, number]) => ({
    op: "wall.add" as const,
    id,
    a: { x: a[0], y: a[1] },
    b: { x: b[0], y: b[1] },
    thickness: 150,
    kind: "existing" as const,
  });
  const piece = (
    id: string,
    kind: Reading["pieces"][number]["kind"],
    name = "",
    doubt: { why: string; clues: string[] } | null = null,
  ): Reading["pieces"][number] => ({
    id,
    kind,
    name,
    sure: doubt ? "assumed" : "read",
    why: doubt?.why ?? "",
    clues: doubt?.clues ?? [],
  });
  return {
    version: 1,
    kind: "pdf",
    status: "ready",
    pages: [{ index: 0, width: 600, height: 500, content: "vector", items: 40 }],
    page: 0,
    scale_by: "ratio",
    scale: {
      mm_per_unit: 10,
      ratio: 50,
      source: "dimensions",
      agree: 1,
      total: 2,
      sure: true,
      text: "Escala 1:50. 1 de 2 cotas calzan.",
    },
    trace: {
      width: 600,
      height: 500,
      paths: [
        [100, 100, 500, 100, 500, 400],
        [100, 100, 100, 400, 500, 400],
      ],
      texts: [{ text: "COCINA", x: 300, y: 250, size: 8, angle: 0 }],
      truncated: false,
    },
    ops: [
      wall("w1", [1000, 1000], [5000, 1000]),
      wall("w2", [5000, 1000], [5000, 4000]),
      wall("w3", [5000, 4000], [1000, 4000]),
      wall("w4", [1000, 4000], [1000, 1000]),
      {
        op: "opening.add",
        id: "o1",
        wall_id: "w1",
        offset: 1000,
        width: 900,
        type: "door",
        swing: "right",
        hinge: "start",
      },
      {
        op: "equipment.place",
        id: "e1",
        label: "Equipo",
        position: { x: 2000, y: 3500 },
        rotation: 0,
        footprint: { w: 900, d: 700 },
      },
      { op: "note.add", id: "n1", text: "COCINA", position: { x: 3000, y: 2500 } },
    ],
    pieces: [
      ...["w1", "w2", "w3", "w4"].map((id) => piece(id, "wall")),
      piece("o1", "door"),
      piece("e1", "equipment", "Equipo", { why: "no encontré su nombre", clues: ["COC-4Q"] }),
      piece("n1", "room", "COCINA"),
    ],
    dims: [
      { text: "4,00", mm: 4000, measured: 4000, ok: true, a: [100, 80], b: [500, 80] },
      { text: "3,20", mm: 3200, measured: 3000, ok: false, a: [80, 100], b: [80, 400] },
    ],
    questions: [],
    notes: [],
    ...over,
  };
}
