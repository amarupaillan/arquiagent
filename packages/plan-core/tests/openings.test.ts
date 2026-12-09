import { describe, expect, it } from "vitest";

import { apply } from "../src/index.ts";
import { build, corridorDoc, errorOf, pt } from "./helpers.ts";

describe("opening.add", () => {
  it("aloja un vano dentro del muro con id y campos", () => {
    const doc = corridorDoc();
    expect(doc.openings.o1).toEqual({
      id: "o1",
      wall_id: "w1",
      offset: 500,
      width: 900,
      type: "door",
    });
  });

  it("acepta un vano que llega exactamente al final del muro", () => {
    const doc = build(
      [{ op: "opening.add", wall_id: "w1", offset: 3100, width: 900, type: "window" }],
      corridorDoc(),
    );
    expect(Object.keys(doc.openings)).toContain("o2");
  });

  it("rechaza un vano que sale del muro por la derecha", () => {
    expect(
      errorOf(
        [{ op: "opening.add", wall_id: "w1", offset: 3200, width: 900, type: "door" }],
        corridorDoc(),
      ).code,
    ).toBe("OPENING_OUT_OF_WALL");
  });

  it("rechaza un vano que se solapa con otro del mismo muro", () => {
    expect(
      errorOf(
        [{ op: "opening.add", wall_id: "w1", offset: 1200, width: 900, type: "window" }],
        corridorDoc(),
      ).code,
    ).toBe("OPENING_OVERLAP");
  });

  it("permite dos vanos que se tocan por el borde", () => {
    const doc = build(
      [{ op: "opening.add", wall_id: "w1", offset: 1400, width: 900, type: "window" }],
      corridorDoc(),
    );
    expect(Object.keys(doc.openings)).toHaveLength(2);
  });

  it("rechaza un muro inexistente", () => {
    expect(
      errorOf([{ op: "opening.add", wall_id: "wX", offset: 0, width: 900, type: "door" }]).code,
    ).toBe("NOT_FOUND");
  });

  it("rechaza un id de vano ya usado", () => {
    expect(
      errorOf(
        [{ op: "opening.add", id: "o1", wall_id: "w1", offset: 2000, width: 900, type: "door" }],
        corridorDoc(),
      ).code,
    ).toBe("ID_EXISTS");
  });

  it("rechaza un desplazamiento negativo por esquema", () => {
    expect(
      errorOf(
        [{ op: "opening.add", wall_id: "w1", offset: -1, width: 900, type: "door" }],
        corridorDoc(),
      ).code,
    ).toBe("INVALID_OP");
  });
});

describe("opening.set", () => {
  it("cambia el ancho si cabe", () => {
    expect(
      build([{ op: "opening.set", id: "o1", patch: { width: 1000 } }], corridorDoc()).openings.o1
        ?.width,
    ).toBe(1000);
  });

  it("revalida: un ancho que se solapa con otro vano se rechaza", () => {
    const doc = build(
      [{ op: "opening.add", wall_id: "w1", offset: 2000, width: 500, type: "window" }],
      corridorDoc(),
    );
    expect(errorOf([{ op: "opening.set", id: "o1", patch: { width: 1600 } }], doc).code).toBe(
      "OPENING_OVERLAP",
    );
  });

  it("rechaza mover el vano fuera del muro", () => {
    expect(
      errorOf([{ op: "opening.set", id: "o1", patch: { offset: 3500 } }], corridorDoc()).code,
    ).toBe("OPENING_OUT_OF_WALL");
  });

  it("puede pasar el vano a otro muro si cabe", () => {
    const doc = build(
      [{ op: "wall.add", id: "w2", a: pt(0, 1000), b: pt(2000, 1000), thickness: 150 }],
      corridorDoc(),
    );
    expect(
      build([{ op: "opening.set", id: "o1", patch: { wall_id: "w2", offset: 100 } }], doc).openings
        .o1?.wall_id,
    ).toBe("w2");
  });

  it("acepta sill y head dentro de límites", () => {
    expect(
      build([{ op: "opening.set", id: "o1", patch: { sill: 900, head: 2100 } }], corridorDoc())
        .openings.o1,
    ).toMatchObject({
      sill: 900,
      head: 2100,
    });
  });

  it("rechaza un parche con un antepecho negativo", () => {
    expect(
      errorOf([{ op: "opening.set", id: "o1", patch: { sill: -1 } }], corridorDoc()).code,
    ).toBe("INVALID_OP");
  });
});

describe("opening.delete", () => {
  it("borra el vano", () => {
    expect(build([{ op: "opening.delete", id: "o1" }], corridorDoc()).openings).toEqual({});
  });

  it("rechaza borrar un vano que usa una cota", () => {
    const doc = build(
      [
        {
          op: "dim.add",
          id: "d1",
          from: { kind: "opening_edge", opening_id: "o1", edge: "start" },
          to: { kind: "point", at: pt(0, 0) },
        },
      ],
      corridorDoc(),
    );
    expect(errorOf([{ op: "opening.delete", id: "o1" }], doc).code).toBe("REF_IN_USE");
  });

  it("rechaza un id inexistente", () => {
    expect(errorOf([{ op: "opening.delete", id: "oX" }], corridorDoc()).code).toBe("NOT_FOUND");
  });

  it("no altera el resto del documento", () => {
    const doc = apply(corridorDoc(), [{ op: "opening.delete", id: "o1" }]);
    expect(doc.ok && doc.value.walls.w1?.thickness).toBe(150);
  });
});
