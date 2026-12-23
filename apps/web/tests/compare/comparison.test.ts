import { type Doc, emptyDoc, planDrawing } from "@arquiagent/plan-core";
import { emptyScene, type SceneDoc, spacesOf } from "@arquiagent/scene-core";
import { describe, expect, it } from "vitest";

import { planExtras } from "../../components/plan/extras";
import { compareFinishes } from "../../lib/compare/finishes";
import { comparisonOf, NO_SCENES } from "../../lib/compare/comparison";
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
const withFinishes = (materials: SceneDoc["materials"]): SceneDoc => ({
  ...emptyScene("p"),
  materials,
});

describe("cambios de material", () => {
  const doc = named();
  const compare = (old: SceneDoc["materials"], now: SceneDoc["materials"]) =>
    compareFinishes({ doc, scene: withFinishes(old) }, { doc, scene: withFinishes(now) });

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
        text: "El piso de “Cocina” pasa de “Porcelanato gris 60 × 60” a “Piso epóxico rojo”",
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
        text: "Las paredes de “Cocina” llevan “Cerámica blanca 30 × 60” puesto de otra forma",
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
    const found = comparisonOf(kitchen(), after, NO_SCENES);
    expect(found.entries.map(({ n, kind }) => [n, kind])).toEqual([
      [1, "removed"],
      [2, "moved"],
    ]);
    expect(found.headline).toBe("2 cambios: 1 quitado y 1 movido");
  });

  it("avisa que no sabe los materiales si falta una de las dos versiones", () => {
    const saved = emptyScene("p");
    const painted = withFinishes({ e1: { material: "pintura_blanca" } });
    const halfKnown = comparisonOf(kitchen(), kitchen(), { before: null, after: painted });
    expect(halfKnown.entries).toEqual([]);
    expect(halfKnown.headline).toBe("No cambió nada a la vista");
    expect(halfKnown.notes.join()).toMatch(/materiales no se comparan/);
    const known = comparisonOf(kitchen(), kitchen(), { before: saved, after: painted });
    expect(known.entries.map(({ kind }) => kind)).toEqual(["material"]);
    expect(known.notes).toEqual([]);
  });

  it("cuenta las piezas y no los renglones", () => {
    expect(comparisonOf(emptyDoc(), kitchen(), NO_SCENES).headline).toBe("8 cambios: 8 agregados");
  });

  it("pone cada marca en la versión donde está la pieza, sin encimar números", () => {
    const { entries } = comparisonOf(kitchen(), after, NO_SCENES);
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
    const all = comparisonOf(emptyDoc(), kitchen(), NO_SCENES).entries;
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
    const { entries } = comparisonOf(emptyDoc(), doc, NO_SCENES);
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
