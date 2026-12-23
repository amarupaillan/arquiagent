import type { Op } from "@arquiagent/ops-schema";
import { describe, expect, it } from "vitest";

import { comparePlans, type Doc, emptyDoc } from "../src/index.ts";
import { build, fixture, pt, squareDoc } from "./helpers.ts";

const piece = (id: string, label: string, x: number, y: number): Op => ({
  op: "equipment.place",
  id,
  label,
  position: pt(x, y),
  rotation: 0,
  footprint: { w: 900, d: 700 },
});
const door: Op = {
  op: "opening.add",
  id: "o1",
  wall_id: "w1",
  offset: 500,
  width: 900,
  type: "door",
};
const kitchen = (...more: Op[]): Doc =>
  build([piece("e1", "Mesón", 1000, 1000), door, ...more], squareDoc());
/** Un cambio directo al documento: lo que se compara son versiones guardadas, no operaciones. */
const edit = (doc: Doc, change: (copy: Doc) => void): Doc => {
  const copy = structuredClone(doc);
  change(copy);
  return copy;
};
const at = <T>(record: Record<string, T>, id: string): T => record[id] as T;
const texts = (a: Doc, b: Doc): string[] => comparePlans(a, b).changes.map((c) => c.text);

describe("comparar dos versiones de un plano", () => {
  it("la misma versión no tiene cambios", () => {
    expect(comparePlans(kitchen(), kitchen())).toEqual({ changes: [], minor: false });
  });

  it("dice lo agregado, lo quitado y lo movido, en ese orden y con sus ids", () => {
    const before = kitchen(piece("e2", "Horno", 2000, 1000));
    const after = edit(kitchen(piece("e3", "Freidora", 2000, 2000)), (doc) => {
      at(doc.equipment, "e1").position = pt(2200, 700);
    });
    expect(comparePlans(before, after).changes).toEqual([
      { kind: "added", before: [], after: ["e3"], text: "Se agregó la freidora" },
      { kind: "removed", before: ["e2"], after: [], text: "Se quitó el horno" },
      {
        kind: "moved",
        before: ["e1"],
        after: ["e1"],
        text: "El mesón se movió 1,20 m hacia la derecha y 30 cm hacia arriba",
      },
    ]);
  });

  it("junta lo que se nombra igual", () => {
    expect(texts(emptyDoc(), squareDoc())).toEqual(["Se agregaron 4 muros"]);
    expect(
      texts(kitchen(), kitchen(piece("e2", "Horno", 1, 1), piece("e3", "Horno", 900, 1))),
    ).toEqual(["Se agregó el horno (2 unidades)"]);
  });

  it("concuerda con los nombres en plural", () => {
    const before = build([piece("e1", "Los quemadores", 0, 0)]);
    const after = edit(before, (doc) => void (at(doc.equipment, "e1").position = pt(0, 500)));
    expect(texts(before, after)).toEqual(["Los quemadores se movieron 50 cm hacia abajo"]);
    expect(texts(emptyDoc(), before)).toEqual(["Se agregaron los quemadores"]);
  });

  it("una pieza que solo creció no se movió, aunque su centro se corra", () => {
    const after = edit(kitchen(), (doc) => {
      Object.assign(at(doc.equipment, "e1"), {
        footprint: { w: 1200, d: 700 },
        position: pt(1150, 1000),
      });
    });
    const [change] = comparePlans(kitchen(), after).changes;
    expect(change?.kind).toBe("changed");
    expect(change?.text).toBe("El mesón ahora mide 1,20 m × 70 cm (antes 90 cm × 70 cm)");
  });

  it("cuenta el giro por el lado corto", () => {
    const from = edit(kitchen(), (doc) => void (at(doc.equipment, "e1").rotation = 350));
    const to = edit(kitchen(), (doc) => void (at(doc.equipment, "e1").rotation = 80));
    expect(texts(from, to)).toEqual(["El mesón giró 90°"]);
  });

  it("dice los demás cambios de un equipo en una sola frase", () => {
    const after = edit(kitchen(), (doc) => {
      Object.assign(at(doc.equipment, "e1"), {
        label: "Mesón de madera",
        height: 900,
        build: { shelf: false, splashback: true },
      });
    });
    expect(texts(kitchen(), after)).toEqual([
      "El mesón ahora tiene 90 cm de alto, ahora es “Mesón de madera”, va sin repisa abajo y va con respaldo",
    ]);
  });

  it("al correr un muro no cuenta los vecinos que se estiran ni la puerta que va con él", () => {
    const after = edit(kitchen(), (doc) => {
      // w1 es el de arriba, con la puerta: sube 50 cm y arrastra las puntas de w2 y w4.
      Object.assign(at(doc.walls, "w1"), { a: pt(0, -500), b: pt(3000, -500) });
      at(doc.walls, "w2").a = pt(3000, -500);
      at(doc.walls, "w4").b = pt(0, -500);
    });
    const told = comparePlans(kitchen(), after);
    expect(told.changes).toEqual([
      { kind: "moved", before: ["w1"], after: ["w1"], text: "El muro se movió 50 cm hacia arriba" },
    ]);
    expect(told.minor).toBe(false);
  });

  it("un muro que se alarga por su cuenta sí se cuenta", () => {
    const line = (x: number): Doc =>
      build([{ op: "wall.add", id: "w1", a: pt(0, 0), b: pt(x, 0), thickness: 150 }]);
    expect(texts(line(3000), line(3500))).toEqual([
      "El muro ahora mide 3,50 m de largo (antes 3,00 m)",
    ]);
  });

  it("nota la puerta que cambió de lugar porque su muro se estiró desde el lado de la medida", () => {
    const wall = (x: number): Doc =>
      build([{ op: "wall.add", id: "w1", a: pt(x, 0), b: pt(4000, 0), thickness: 150 }, door]);
    expect(texts(wall(0), wall(-300))).toContain("La puerta se movió 30 cm hacia la izquierda");
  });

  it("dice los cambios de una puerta", () => {
    const after = edit(kitchen(), (doc) => {
      Object.assign(at(doc.openings, "o1"), { offset: 1500, width: 1000 });
    });
    expect(texts(kitchen(), after)).toEqual([
      "La puerta se movió 1,05 m hacia la derecha y ahora mide 1,00 m de ancho (antes 90 cm)",
    ]);
  });

  it("una puerta abre de otra forma solo si se ve distinta", () => {
    const hung = (more: object, back = false): Doc =>
      edit(kitchen(), (doc) => {
        const wall = at(doc.walls, "w1");
        const long = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y);
        if (back) [wall.a, wall.b] = [wall.b, wall.a];
        Object.assign(at(doc.openings, "o1"), back ? { offset: long - 1400 } : {}, more);
      });
    const left = hung({ swing: "left" });
    expect(texts(left, hung({ swing: "left", hinge: "start" }))).toEqual([]);
    expect(texts(left, hung({ swing: "right", hinge: "end" }, true))).toEqual([]);
    expect(texts(left, hung({ swing: "left", hinge: "end" }))).toEqual([
      "La puerta abre de otra forma",
    ]);
  });

  it("si se pierde un dato lo dice, y no pone cero", () => {
    const window = (more: object): Doc =>
      edit(kitchen(), (doc) => {
        Object.assign(at(doc.openings, "o1"), { type: "window", ...more });
      });
    expect(texts(window({ sill: 900, head: 2100 }), window({}))).toEqual([
      "La ventana quedó sin altura de partida definida y quedó sin altura superior definida",
    ]);
  });

  it("una cenefa, un cielo o un ducto releídos son los mismos", () => {
    const corners = [pt(0, 0), pt(1000, 0), pt(1000, 500), pt(0, 500)];
    const turned = [...corners.slice(2), ...corners.slice(0, 2)];
    const read = (n: number, polygon: typeof corners): Doc =>
      edit(kitchen(), (doc) => {
        doc.spaces[`r${n}`] = { id: `r${n}`, name: "Cocina", anchor: pt(1500, 1500) };
        doc.soffits[`s${n}`] = { id: `s${n}`, polygon, drop: 300 };
        doc.ceilings[`c${n}`] = {
          id: `c${n}`,
          space_id: `r${n}`,
          shape: { kind: "flat", h: 2400 },
        };
        doc.elements[`d${n}`] = {
          id: `d${n}`,
          type: "duct",
          path: [pt(0, 0), pt(0, 900)],
          section: { kind: "round", diameter: 300 },
          base_z: 2000,
        };
      });
    expect(comparePlans(read(1, corners), read(2, turned)).changes).toEqual([]);
  });

  it("la misma pieza con otro id no se quitó ni se agregó", () => {
    const rename = (doc: Doc): Doc =>
      JSON.parse(
        JSON.stringify(doc).replace(
          /"(w|e|o)(\d)"/g,
          (_, letter: string, n: string) => `"${letter}9${n}"`,
        ),
      ) as Doc;
    expect(comparePlans(kitchen(), rename(kitchen())).changes).toEqual([]);
    const moved = edit(rename(kitchen()), (doc) => {
      at(doc.equipment, "e91").position = pt(1500, 1000);
    });
    expect(comparePlans(kitchen(), moved).changes).toEqual([
      {
        kind: "moved",
        before: ["e1"],
        after: ["e91"],
        text: "El mesón se movió 50 cm hacia la derecha",
      },
    ]);
  });

  it("con varias iguales, junta cada una con la más cercana", () => {
    const before = build([piece("e1", "Horno", 0, 0), piece("e2", "Horno", 3000, 0)]);
    const after = build([piece("e8", "Horno", 3100, 0), piece("e9", "Horno", 100, 0)]);
    expect(comparePlans(before, after).changes.map((c) => [c.before, c.after])).toEqual([
      [["e2"], ["e8"]],
      [["e1"], ["e9"]],
    ]);
  });

  it("dice cuánto creció un recinto con nombre", () => {
    const room = (side: number): Doc =>
      build(
        [{ op: "note.add", id: "n1", position: pt(1500, 1500), text: "Cocina" }],
        squareDoc(side),
      );
    expect(texts(room(3000), room(4000))).toContain(
      "La superficie de “Cocina” pasa de 8,1 a 14,8 m²",
    );
  });

  it("avisa de la altura general del cielo", () => {
    const after = edit(kitchen(), (doc) => void (doc.level.ceiling_h = 2700));
    expect(texts(kitchen(), after)).toEqual(["La altura general del cielo ahora es 2,70 m"]);
  });

  it("lo que no sabe describir igual lo avisa", () => {
    const after = edit(kitchen(), (doc) => {
      Object.assign(at(doc.equipment, "e1"), { algo_nuevo: 1 });
    });
    expect(texts(kitchen(), after)).toEqual(["El mesón tiene otros detalles distintos"]);
  });

  it("cotas y datos internos se resumen, no se listan", () => {
    const after = edit(kitchen(), (doc) => {
      doc.facts["e1.height"] = { source: "typed", sure: "verified" };
    });
    expect(comparePlans(kitchen(), after)).toEqual({ changes: [], minor: true });
  });

  it("los planos de muestra se comparan enteros sin nombrar ningún id", () => {
    const [a, b] = [fixture("cocina-simple"), fixture("cocina-en-l")];
    for (const [from, to] of [
      [a, b],
      [b, a],
      [emptyDoc(), b],
    ] as const) {
      const { changes } = comparePlans(from, to);
      expect(changes.length).toBeGreaterThan(0);
      for (const { text } of changes) expect(text).not.toMatch(/undefined|NaN|esa pieza/);
    }
  });
});
