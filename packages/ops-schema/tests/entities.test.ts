import { describe, expect, it } from "vitest";

import { Dimension, Equipment, Note, Opening, Room, Soffit, Underlay, Wall } from "../src/index.ts";

const wall = {
  id: "w1",
  a: { x: 0, y: 0 },
  b: { x: 4000, y: 0 },
  thickness: 150,
  kind: "new",
};

describe("Wall", () => {
  it("acepta un muro válido", () => {
    expect(Wall.safeParse(wall).success).toBe(true);
  });

  it("acepta un espesor en el límite inferior de 10 mm", () => {
    expect(Wall.safeParse({ ...wall, thickness: 10 }).success).toBe(true);
  });

  it("rechaza un espesor de 9 mm", () => {
    expect(Wall.safeParse({ ...wall, thickness: 9 }).success).toBe(false);
  });

  it("rechaza un espesor de 1001 mm", () => {
    expect(Wall.safeParse({ ...wall, thickness: 1001 }).success).toBe(false);
  });

  it("rechaza espesor cero o negativo", () => {
    expect(Wall.safeParse({ ...wall, thickness: 0 }).success).toBe(false);
    expect(Wall.safeParse({ ...wall, thickness: -150 }).success).toBe(false);
  });

  it("rechaza una altura menor que 1000 mm", () => {
    expect(Wall.safeParse({ ...wall, height: 999 }).success).toBe(false);
  });

  it("rechaza un tipo de muro fuera de existing, new y demolish", () => {
    expect(Wall.safeParse({ ...wall, kind: "ghost" }).success).toBe(false);
  });

  it("rechaza claves extra", () => {
    expect(Wall.safeParse({ ...wall, color: "red" }).success).toBe(false);
  });
});

describe("Opening", () => {
  const opening = { id: "o1", wall_id: "w1", offset: 500, width: 900, type: "door" };

  it("acepta un vano válido", () => {
    expect(Opening.safeParse(opening).success).toBe(true);
  });

  it("rechaza un ancho menor que 300 mm", () => {
    expect(Opening.safeParse({ ...opening, width: 299 }).success).toBe(false);
  });

  it("rechaza un desplazamiento negativo", () => {
    expect(Opening.safeParse({ ...opening, offset: -1 }).success).toBe(false);
  });

  it("rechaza un tipo de vano desconocido", () => {
    expect(Opening.safeParse({ ...opening, type: "skylight" }).success).toBe(false);
  });

  it("rechaza un antepecho fuera de 0 a 10000 mm", () => {
    expect(Opening.safeParse({ ...opening, sill: -5 }).success).toBe(false);
  });
});

describe("Soffit", () => {
  const soffit = {
    id: "s1",
    polygon: [
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
      { x: 1000, y: 300 },
    ],
    drop: 300,
  };

  it("acepta una cenefa de tres vértices", () => {
    expect(Soffit.safeParse(soffit).success).toBe(true);
  });

  it("rechaza una cenefa con menos de tres vértices", () => {
    expect(Soffit.safeParse({ ...soffit, polygon: soffit.polygon.slice(0, 2) }).success).toBe(
      false,
    );
  });

  it("rechaza una caída mayor que 3000 mm", () => {
    expect(Soffit.safeParse({ ...soffit, drop: 3001 }).success).toBe(false);
  });

  it("rechaza una profundidad menor que 20 mm", () => {
    expect(Soffit.safeParse({ ...soffit, depth: 19 }).success).toBe(false);
  });
});

describe("Equipment", () => {
  const equipment = {
    id: "e1",
    label: "Horno",
    footprint: { w: 800, d: 800 },
    position: { x: 100, y: 100 },
    rotation: 0,
    provisional: true,
  };

  it("acepta un equipo provisional sin catálogo", () => {
    expect(Equipment.safeParse(equipment).success).toBe(true);
  });

  it("guarda cómo está hecho lo que no es como siempre: sin patas, sin repisa, con respaldo", () => {
    const build = { stand: "wall", shelf: false, splashback: true };
    expect(Equipment.parse({ ...equipment, build }).build).toEqual(build);
  });

  it("rechaza una parte o un apoyo que no existe", () => {
    expect(Equipment.safeParse({ ...equipment, build: { stand: "air" } }).success).toBe(false);
    expect(Equipment.safeParse({ ...equipment, build: { wheels: true } }).success).toBe(false);
  });

  it("rechaza una rotación fuera de -360 a 360 grados", () => {
    expect(Equipment.safeParse({ ...equipment, rotation: 361 }).success).toBe(false);
  });

  it("rechaza una etiqueta vacía", () => {
    expect(Equipment.safeParse({ ...equipment, label: "" }).success).toBe(false);
  });

  it("rechaza provisional que no sea booleano", () => {
    expect(Equipment.safeParse({ ...equipment, provisional: "yes" }).success).toBe(false);
  });
});

describe("Dimension", () => {
  const dimension = {
    id: "d1",
    from_ref: { kind: "point", at: { x: 0, y: 0 } },
    to_ref: { kind: "point", at: { x: 1000, y: 0 } },
    offset: 400,
  };

  it("acepta una cota válida", () => {
    expect(Dimension.safeParse(dimension).success).toBe(true);
  });

  it("rechaza un desplazamiento mayor que 100 m", () => {
    expect(Dimension.safeParse({ ...dimension, offset: 100_001 }).success).toBe(false);
  });

  it("rechaza un valor de override de cero", () => {
    expect(Dimension.safeParse({ ...dimension, value_override: 0 }).success).toBe(false);
  });
});

describe("Note", () => {
  const note = { id: "n1", position: { x: 0, y: 0 }, text: "Revisar", stroke_ids: [] };

  it("acepta una nota con texto", () => {
    expect(Note.safeParse(note).success).toBe(true);
  });

  it("rechaza una nota vacía", () => {
    expect(Note.safeParse({ ...note, text: "" }).success).toBe(false);
  });

  it("rechaza una nota de más de 500 caracteres", () => {
    expect(Note.safeParse({ ...note, text: "x".repeat(501) }).success).toBe(false);
  });
});

describe("Room", () => {
  it("acepta un recinto con tres muros", () => {
    expect(
      Room.safeParse({ id: "r1", name: "Cocina", boundary_wall_ids: ["w1", "w2", "w3"] }).success,
    ).toBe(true);
  });

  it("rechaza un recinto con menos de tres muros", () => {
    expect(Room.safeParse({ id: "r1", name: "Cocina", boundary_wall_ids: ["w1"] }).success).toBe(
      false,
    );
  });
});

describe("Underlay", () => {
  const underlay = {
    id: "u1",
    kind: "image",
    url: "https://example.com/calco.png",
    transform: { translate: { x: 0, y: 0 }, scale: 1, rotation: 0 },
    size: { w: 10000, h: 8000 },
    opacity: 0.5,
  };

  it("acepta un calco válido", () => {
    expect(Underlay.safeParse(underlay).success).toBe(true);
  });

  it("rechaza una opacidad mayor que 1", () => {
    expect(Underlay.safeParse({ ...underlay, opacity: 1.5 }).success).toBe(false);
  });

  it("rechaza una escala de cero", () => {
    expect(
      Underlay.safeParse({
        ...underlay,
        transform: { ...underlay.transform, scale: 0 },
      }).success,
    ).toBe(false);
  });

  it("rechaza un tipo de calco desconocido", () => {
    expect(Underlay.safeParse({ ...underlay, kind: "svg" }).success).toBe(false);
  });
});
