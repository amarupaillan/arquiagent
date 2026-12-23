import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  admits,
  catalogue,
  DEFAULT_LOOKS,
  findMaterials,
  finishMaterial,
  finishName,
  LEGACY,
  lookMaterial,
  materialOf,
  MATERIALS,
  normalFinish,
} from "../../src/materials.ts";
import { Finish } from "../../src/scene.ts";

/** Every id that plans saved before this catalogue may have, with the colour it had. */
const BEFORE: Readonly<Record<string, string>> = {
  ceramica_blanca_20x20: "#e6e7e4",
  ceramica_blanca_30x60: "#e8e8e5",
  ceramica_gris_30x60: "#a9aaa8",
  azulejo_metro_blanco: "#e4e4df",
  azulejo_metro_verde: "#2f5a4a",
  pintura_blanca: "#e9e8e4",
  pintura_blanco_invierno: "#e3dccb",
  pintura_gris_claro: "#c3c5c4",
  pintura_gris_grafito: "#55595b",
  pvc_sanitario_blanco: "#e7eaea",
  porcelanato_gris_60x60: "#9a9a97",
  porcelanato_beige_60x60: "#c4b8a3",
  gres_rojo_20x20: "#8a4532",
  epoxico_gris: "#8b9194",
  epoxico_rojo: "#8c3a31",
  hormigon_afinado: "#9b9994",
  cielo_americano_60x60: "#dfdfda",
  cielo_yeso_carton: "#ebeae7",
  acero_inoxidable: "#c4c5c5",
  acero_galvanizado: "#b0b6b9",
  acero_oscuro: "#4a4c4e",
  aluminio_blanco: "#e2e3e2",
  aluminio_negro: "#26282a",
  fierro_fundido: "#2b2b2c",
  roble: "#b3946c",
  madera_oscura: "#5d4130",
  granito_gris: "#8f8d8b",
  granito_negro: "#2b2c2f",
  terrazo_blanco: "#c9c5bc",
  vidrio: "#dbe8e5",
  esmalte_blanco: "#e8e9e9",
  puerta_blanca: "#dedcd6",
  goma_negra: "#222223",
  sin_definir: "#bdbab4",
};
const hexOf = (rgb: readonly number[]) =>
  `#${rgb
    .map((c) =>
      Math.round(c * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

const ids = Object.keys(MATERIALS);
const colour = fc.constantFrom("#c3c5c4", "#222222", "#8a4532", "#2f5a4a");
const side = fc.integer({ min: 10, max: 3600 });
const finish = fc.record(
  {
    material: fc.constantFrom(...ids, ...Object.keys(BEFORE)),
    color: colour,
    tile: fc.record({ w: side, h: side }),
    joint: fc.record({ mm: fc.integer({ min: 0, max: 30 }), color: colour }, { requiredKeys: [] }),
    laying: fc.constantFrom("grid" as const, "brick" as const, "herringbone" as const),
    rotation: fc.constantFrom(0, 45, 90),
    up_to_z: fc.constantFrom(1200, 2100),
  },
  { requiredKeys: ["material"] },
);

describe("old ids", () => {
  it.each(Object.entries(BEFORE))("%s keeps its look", (id, hex) => {
    const material = materialOf(id)!;
    expect(hexOf(material.color)).toBe(hex);
    const now = normalFinish({ material: id });
    expect(Object.hasOwn(MATERIALS, now.material)).toBe(true);
    expect(finishMaterial(now)).toEqual(material);
    const size = /_(\d+)x(\d+)$/.exec(id);
    if (size) {
      expect(material.texture!.params).toMatchObject({
        tile_w: Number(size[1]) * 10,
        tile_h: Number(size[2]) * 10,
      });
    }
  });
  it("has no other", () => {
    expect(Object.keys(LEGACY).filter((id) => !(id in BEFORE))).toEqual([]);
  });
  it("lets what was asked now win over what the old id meant", () => {
    expect(
      normalFinish({ material: "porcelanato_beige_60x60", tile: { w: 200, h: 200 }, up_to_z: 900 }),
    ).toEqual({
      material: "porcelanato",
      color: "#c4b8a3",
      tile: { w: 200, h: 200 },
      up_to_z: 900,
    });
  });
});

describe("finishMaterial", () => {
  it("is the plain material without parameters, and nothing for what does not exist", () => {
    for (const id of ids) {
      expect(finishMaterial({ material: id, rotation: 45, up_to_z: 100 })).toBe(MATERIALS[id]);
      expect(MATERIALS[id]!.key).toBe(id);
    }
    for (const id of ["constructor", "__proto__", "toString", "nada"]) {
      expect(finishMaterial({ material: id })).toBeUndefined();
      expect(materialOf(id)).toBeUndefined();
      expect(normalFinish({ material: id })).toEqual({ material: id });
    }
  });

  it("has one key per combination", () => {
    const base = { material: "porcelanato", color: "#c3c5c4", tile: { w: 200, h: 200 } };
    const many: Finish[] = [
      { material: "porcelanato" },
      base,
      { ...base, color: "#c3c5c5" },
      { ...base, tile: { w: 200, h: 400 } },
      { ...base, tile: { w: 400, h: 200 } },
      { ...base, joint: { mm: 2 } },
      { ...base, joint: { mm: 2, color: "#222222" } },
      { ...base, joint: { color: "#222222" } },
      { ...base, laying: "brick" },
      { ...base, laying: "herringbone" },
      { ...base, material: "ceramica" },
    ];
    expect(new Set(many.map((f) => finishMaterial(f)!.key)).size).toBe(many.length);
    expect(finishMaterial({ ...base, rotation: 45, up_to_z: 900 })!.key).toBe(
      finishMaterial(structuredClone(base))!.key,
    );
  });

  it("holds for any finish the contract lets in", () => {
    fc.assert(
      fc.property(finish, (f) => {
        const now = normalFinish(f);
        expect(Finish.safeParse(now).success).toBe(true);
        expect(normalFinish(now)).toEqual(now);
        const material = finishMaterial(f)!;
        expect(material).toEqual(finishMaterial(now));
        expect(finishName(f)).toBe(finishName(now));
        // Turning it changes how it is said, and not what the catalogue calls it.
        if (Math.abs((now.rotation ?? 0) % 90) !== 45) expect(finishName(f)).toBe(material.name);
        for (const c of material.color) expect(c >= 0 && c <= 1).toBe(true);
        expect(finishName(f)).not.toMatch(/undefined|NaN| {2}/);
        const can = admits(f.material);
        if (!can.color) expect(now.color).toBeUndefined();
        if (!can.tile) expect(now.tile).toBeUndefined();
      }),
      { numRuns: 400 },
    );
  });
});

describe("finishName", () => {
  it.each<[Finish, string]>([
    [
      { material: "porcelanato", color: "#c3c5c4", tile: { w: 200, h: 200 }, joint: { mm: 2 } },
      "Porcelanato gris claro 20 × 20, junta 2 mm",
    ],
    [{ material: "porcelanato" }, "Porcelanato gris 60 × 60"],
    [{ material: "ceramica_blanca_20x20" }, "Cerámica blanca 20 × 20"],
    [{ material: "azulejo-metro" }, "Azulejo metro blanco 15 × 7,5"],
    [
      { material: "porcelanato-madera", tile: { w: 225, h: 900 }, laying: "herringbone" },
      "Porcelanato símil madera 22,5 × 90 en espiga",
    ],
    [{ material: "porcelanato", laying: "brick" }, "Porcelanato gris 60 × 60 trabado"],
    [{ material: "ceramica", laying: "brick" }, "Cerámica blanca 20 × 20 trabada"],
    [{ material: "porcelanato", rotation: 45 }, "Porcelanato gris 60 × 60 en diagonal"],
    [
      { material: "porcelanato", joint: { mm: 1.5, color: "#1f2022" } },
      "Porcelanato gris 60 × 60, junta 1,5 mm negro",
    ],
    [{ material: "pintura", color: "#e3dccb", up_to_z: 1200 }, "Pintura blanco invierno"],
    [{ material: "cobre", rotation: 45 }, "Cobre"],
    [{ material: "pintura_blanca", rotation: 45 }, "Pintura blanca"],
    [{ material: "acero_inoxidable" }, "Acero inoxidable 304 satinado"],
  ])("%j", (f, name) => expect(finishName(f)).toBe(name));
});

describe("catalogue", () => {
  it("offers every material but the undefined one", () => {
    const list = catalogue();
    expect(list.map((m) => m.id).sort()).toEqual(ids.filter((id) => id !== "sin-definir").sort());
    for (const m of list) {
      expect(m.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(m.name).not.toBe("");
      expect(m.words).not.toBe("");
      expect(m.use.length).toBeGreaterThan(0);
      expect(m.admits).toEqual(admits(m.id));
      // A material is found by its own name.
      expect(findMaterials(m.name)[0]).toBe(m.id);
    }
    for (const use of ["floor", "wall", "ceiling", "piece"] as const) {
      expect(list.filter((m) => m.use.includes(use)).length).toBeGreaterThan(2);
    }
  });

  it("keeps the bare metals metallic and the rest not", () => {
    const bare = /^(acero|cobre|laton|bronce|aluminio)(?!-blanco|-negro$)/;
    for (const m of Object.values(MATERIALS)) {
      const metal = bare.test(m.key) || m.key === "acero-negro";
      expect([m.key, m.metalness]).toEqual([m.key, metal ? 1 : 0]);
    }
  });

  it("takes a look, or a material by its id", () => {
    for (const [look, id] of Object.entries(DEFAULT_LOOKS)) {
      if (!id.startsWith("marca_")) expect(lookMaterial(look)).toBe(MATERIALS[id]);
    }
    // The marks of the services are signs: nobody chooses one as a finish.
    expect(lookMaterial("service_gas").key).toBe("marca_gas");
    expect(materialOf("marca_gas")).toBeUndefined();
    expect(lookMaterial("cobre").key).toBe("cobre");
    expect(lookMaterial("constructor").key).toBe("sin-definir");
  });
});
