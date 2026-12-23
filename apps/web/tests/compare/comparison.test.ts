import { type Doc, emptyDoc, planDrawing } from "@arquiagent/plan-core";
import { type SceneDoc, spacesOf } from "@arquiagent/scene-core";
import { describe, expect, it } from "vitest";

import { planExtras } from "../../components/plan/extras";
import { compareFinishes } from "../../lib/compare/finishes";
import { comparisonOf } from "../../lib/compare/comparison";
import { marksOf, movesOf } from "../../lib/compare/marks";
import { kitchen } from "../stub-resolve";

const edit = (change: (doc: Doc) => void): Doc => {
  const doc = structuredClone(kitchen());
  change(doc);
  return doc;
};
const named = (): Doc =>
  edit((doc) => {
    doc.spaces = { r1: { id: "r1", name: "Cocina", anchor: { x: 2700, y: 2500 } } };
  });
/** Las terminaciones van en el plano de cada versión. */
const withFinishes = (doc: Doc, finishes: SceneDoc["materials"]): Doc => ({ ...doc, finishes });

describe("cambios de material", () => {
  const doc = named();
  const compare = (old: SceneDoc["materials"], now: SceneDoc["materials"]) =>
    compareFinishes(withFinishes(doc, old), withFinishes(doc, now));

  it("nombra el recinto y los dos materiales, sin claves ni ids", () => {
    expect(spacesOf(doc)[0]?.id).toBe("r1");
    expect(
      compare(
        { "r1:floor": { material: "porcelanato_gris_60x60" } },
        { "r1:floor": { material: "epoxico_rojo" }, "r1:walls": { material: "pintura_blanca" } },
      ),
    ).toEqual([
      {
        ids: ["r1"],
        text: "El piso de “Cocina” pasa de “Porcelanato gris 60 × 60” a “Epóxico con flakes rojo ladrillo”",
      },
      { ids: ["r1"], text: "Las paredes de “Cocina” ahora llevan “Pintura blanca”" },
    ]);
  });

  it("junta las dos caras de un muro y nombra las piezas", () => {
    const white = { material: "pintura_blanca" };
    expect(compare({ "w1:left": white, "w1:right": white, e1: white }, {})).toEqual([
      { ids: ["e1"], text: "El mesón ya no lleva “Pintura blanca”" },
      { ids: ["w1"], text: "Una cara del muro ya no lleva “Pintura blanca”" },
    ]);
  });

  it("nota el mismo material puesto de otra forma, y nada si es igual", () => {
    const tiles = { material: "ceramica_blanca_30x60" };
    expect(compare({ "r1:walls": tiles }, { "r1:walls": { ...tiles, up_to_z: 2100 } })).toEqual([
      {
        ids: ["r1"],
        text: "Las paredes de “Cocina” llevan “Cerámica blanca 30 × 60, junta 2,5 mm gris” puesto de otra forma",
      },
    ]);
    expect(compare({ "r1:walls": tiles }, { "r1:walls": { ...tiles } })).toEqual([]);
  });

  it("lo que está en una sola versión no es un cambio de material", () => {
    expect(compare({ e99: { material: "pintura_blanca" } }, {})).toEqual([]);
  });
});

describe("la comparación entera", () => {
  const after = edit((doc) => {
    delete doc.equipment.e3;
    Object.assign(doc.equipment.e1 as object, { position: { x: 2300, y: 350 } });
  });

  it("numera los cambios en el orden de la lista y los resume", () => {
    const found = comparisonOf(kitchen(), after);
    expect(found.entries.map(({ n, kind }) => [n, kind])).toEqual([
      [1, "removed"],
      [2, "moved"],
    ]);
    expect(found.headline).toBe("2 cambios: 1 quitado y 1 movido");
  });

  it("una versión de antes de los materiales se compara igual, y no avisa nada", () => {
    const painted = withFinishes(kitchen(), { e1: { material: "pintura" } });
    const found = comparisonOf(kitchen(), painted);
    expect(found.entries.map(({ kind }) => kind)).toEqual(["material"]);
    expect(found.notes).toEqual([]);
    expect(comparisonOf(kitchen(), kitchen()).headline).toBe("No cambió nada a la vista");
  });

  it("cuenta lo de todos los recintos, las zonas del piso y las luces", () => {
    const polygon = [
      { x: 500, y: 500 },
      { x: 900, y: 500 },
      { x: 900, y: 900 },
    ];
    const more: Doc = {
      ...withFinishes(kitchen(), { "*:floor": { material: "porcelanato" } }),
      zones: { z1: { id: "z1", polygon, finish: { material: "cobre" } } },
      lights: {
        l1: { id: "l1", kind: "panel", position: { x: 900, y: 900 }, kelvin: 4000 },
        l2: { id: "l2", kind: "panel", position: { x: 1900, y: 900 }, kelvin: 4000 },
      },
    };
    expect(comparisonOf(kitchen(), more).entries.map(({ text }) => text)).toEqual([
      "Se agregaron 2 luces",
      expect.stringMatching(/^El piso ahora lleva “Porcelanato/),
      "El piso tiene una zona nueva de “Cobre”",
    ]);
    expect(comparisonOf(more, more).entries).toEqual([]);
  });

  it("cuenta las piezas y no los renglones", () => {
    expect(comparisonOf(emptyDoc(), kitchen()).headline).toBe("8 cambios: 8 agregados");
  });

  it("pone cada marca en la versión donde está la pieza, sin encimar números", () => {
    const { entries } = comparisonOf(kitchen(), after);
    const radius = 100;
    const old = marksOf(kitchen(), planDrawing(kitchen()), entries, "before", radius, [], 100);
    const now = marksOf(after, planDrawing(after), entries, "after", radius, [], 100);
    expect(old.map(({ n, id }) => [n, id])).toEqual([
      [1, "e3"],
      [2, "e1"],
    ]);
    expect(now.map(({ n, id }) => [n, id])).toEqual([[2, "e1"]]);
    expect(movesOf(old, now)).toEqual([
      [
        { x: 1300, y: 350 },
        { x: 2300, y: 350 },
      ],
    ]);
    const all = comparisonOf(emptyDoc(), kitchen()).entries;
    const marks = marksOf(kitchen(), planDrawing(kitchen()), all, "after", radius, [], 100);
    expect(marks).toHaveLength(8);
    marks.forEach((a, i) =>
      marks.slice(i + 1).forEach((b) => {
        expect(Math.hypot(a.at.x - b.at.x, a.at.y - b.at.y)).toBeGreaterThanOrEqual(radius * 2);
      }),
    );
  });

  it("el número de un recinto va al lado de su nombre, sin taparlo", () => {
    const doc = named();
    const drawing = planDrawing(doc);
    const { entries } = comparisonOf(emptyDoc(), doc);
    const [name] = planExtras(doc, drawing).rooms;
    if (!name) throw new Error("la cocina de prueba no tiene recinto");
    const text = 200;
    const radius = 100;
    // Dos cambios del mismo recinto: superficie y piso, por ejemplo.
    const twice = [...entries, ...entries.map((entry) => ({ ...entry, n: entry.n + 100 }))];
    const marks = marksOf(doc, drawing, twice, "after", radius, [name], text).filter(
      ({ id }) => id === name.id,
    );
    expect(marks).toHaveLength(2);
    const edge = name.at.x - (name.name.length * 0.62 * text) / 2 - radius;
    for (const { at } of marks) expect(at.x).toBeLessThan(edge);
  });
});
