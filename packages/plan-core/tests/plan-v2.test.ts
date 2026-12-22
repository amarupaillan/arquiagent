import type { Op } from "@arquiagent/ops-schema";
import { PlanDoc } from "@arquiagent/plan-contract";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { apply, canonicalJson, type Doc, invert, validate } from "../src/index.ts";
import { build, errorOf, fixture, FIXTURE_NAMES, pt } from "./helpers.ts";

/** Aplica, comprueba que el resultado cumple el contrato y que deshacer es exacto. */
function run(doc: Doc, ops: Op[]): Doc {
  const after = build(ops, doc);
  expect(PlanDoc.safeParse(after).error).toBeUndefined();
  const undo = invert(doc, ops);
  if (!undo.ok) throw new Error(undo.error.message);
  const back = apply(after, undo.value);
  if (!back.ok) throw new Error(back.error.message);
  expect(JSON.stringify(back.value)).toBe(JSON.stringify(doc));
  return after;
}
const simple = () => fixture("cocina-simple");
const ele = () => fixture("cocina-en-l");
const noticesOf = (doc: Doc, ops: Op[]) => {
  const result = apply(doc, ops);
  if (!result.ok) throw new Error(result.error.message);
  return result.notices ?? [];
};

describe("recintos, cielos y altura general", () => {
  it("space.add numera con r y space.set borra un dato solo con null", () => {
    const doc = run(simple(), [
      { op: "space.add", name: "Bodega", use: "storage", anchor: pt(1, 1), floor_z: -20 },
      { op: "space.set", id: "r2", patch: { floor_z: null, use: "cold" } },
    ]);
    expect(doc.spaces.r2).toEqual({ id: "r2", name: "Bodega", use: "cold", anchor: pt(1, 1) });
    expect(errorOf([{ op: "space.set", id: "r9", patch: { name: "x" } }], simple()).code).toBe(
      "NOT_FOUND",
    );
    expect(
      errorOf([{ op: "space.add", id: "r1", name: "x", anchor: pt(0, 0) }], simple()).code,
    ).toBe("ID_EXISTS");
  });

  it("space.delete se lleva su cielo y los datos de ambos; una zona dibujada se queda suelta", () => {
    const doc = build(
      [
        {
          op: "ceiling.set",
          id: "c2",
          patch: { polygon: [pt(3700, 100), pt(5000, 100), pt(5000, 900)] },
        },
        { op: "fact.set", key: "c1.shape", fact: { source: "survey", sure: "verified" } },
        { op: "fact.set", key: "r1.name", fact: { source: "voice", sure: "read" } },
      ],
      ele(),
    );
    const gone = run(doc, [
      { op: "space.delete", id: "r1" },
      { op: "space.delete", id: "r2" },
    ]);
    expect(Object.keys(gone.ceilings)).toEqual(["c2"]);
    expect(gone.ceilings.c2).not.toHaveProperty("space_id");
    expect(gone.facts).toEqual({});
    expect(validate(gone).filter((w) => w.code === "REF_NOT_FOUND")).toEqual([]);
  });

  it("ceiling: exige cubrir algo que existe y un corte que avanza", () => {
    const flat = { kind: "flat", h: 2400 } as const;
    expect(errorOf([{ op: "ceiling.add", shape: flat }], ele()).code).toBe("INVALID_ENTITY");
    expect(errorOf([{ op: "ceiling.add", space_id: "r9", shape: flat }], ele()).code).toBe(
      "NOT_FOUND",
    );
    expect(errorOf([{ op: "ceiling.set", id: "c1", patch: { space_id: null } }], ele()).code).toBe(
      "INVALID_ENTITY",
    );
    const points = [
      { u: 0, h: 2400 },
      { u: 0, h: 2500 },
    ];
    const shape = { kind: "profile", origin: pt(0, 0), dir_deg: 0, points } as const;
    expect(
      errorOf([{ op: "ceiling.set", id: "c1", patch: { shape: { ...shape, points } } }], ele())
        .code,
    ).toBe("INVALID_ENTITY");
    const doc = run(ele(), [
      { op: "ceiling.set", id: "c1", patch: { shape: flat, thickness: null } },
      { op: "ceiling.delete", id: "c2" },
    ]);
    expect(doc.ceilings).toEqual({
      c1: { id: "c1", space_id: "r1", shape: flat, state: "existing" },
    });
  });

  it("level.set cambia y borra la altura general", () => {
    expect(run(simple(), [{ op: "level.set", patch: { ceiling_h: 2600 } }]).level).toEqual({
      ceiling_h: 2600,
    });
    expect(run(simple(), [{ op: "level.set", patch: { ceiling_h: null } }]).level).toEqual({});
  });
});

describe("elementos y datos", () => {
  it("element.add, set y delete", () => {
    const duct: Op = {
      op: "element.add",
      type: "duct",
      path: [
        { x: 0, y: 0, z: 2300 },
        { x: 0, y: 0, z: 2700 },
      ],
      section: { kind: "round", diameter: 300 },
      base_z: 2300,
    };
    const doc = run(ele(), [duct, { op: "element.set", id: "k1", patch: { state: null } }]);
    expect(Object.keys(doc.elements)).toEqual(["k1", "k2"]);
    expect(doc.elements.k1).not.toHaveProperty("state");
    expect(run(ele(), [{ op: "element.delete", id: "k1" }]).elements).toEqual({});
    const flat = { ...duct, path: [pt(0, 0), pt(0, 0)] };
    expect(errorOf([flat], ele()).code).toBe("ZERO_LENGTH");
  });

  it("fact.set anota y borra; una pieza que no existe no puede tener datos", () => {
    const fact = { source: "typed", sure: "verified" } as const;
    const doc = run(simple(), [
      { op: "fact.set", key: "e1.footprint", fact },
      { op: "fact.set", key: "v1.width", fact: null },
    ]);
    expect(doc.facts["e1.footprint"]).toEqual(fact);
    expect(doc.facts).not.toHaveProperty("v1.width");
    expect(errorOf([{ op: "fact.set", key: "e9.height", fact }], simple()).code).toBe("NOT_FOUND");
  });

  it("borrar una pieza borra sus datos y los de sus vanos, y su id no se reutiliza", () => {
    const doc = run(simple(), [{ op: "wall.delete", id: "w1" }]);
    expect(Object.keys(doc.facts)).toEqual(["level.ceiling_h"]);
    const again = build(
      [
        { op: "wall.delete", id: "w4" },
        { op: "wall.add", a: pt(0, 9000), b: pt(900, 9000), thickness: 100 },
      ],
      simple(),
    );
    expect(Object.keys(again.walls)).toEqual(["w1", "w2", "w3", "w5"]);
  });
});

describe("cenefas, equipos y vanos", () => {
  it("soffit.set cambia forma, caída y canto, y rechaza un polígono sin área", () => {
    const polygon = [pt(0, 0), pt(1000, 0), pt(1000, 400), pt(0, 400)];
    const doc = run(ele(), [
      { op: "soffit.set", id: "s1", patch: { polygon, drop: 250, edge: null, state: "existing" } },
    ]);
    expect(doc.soffits.s1).toEqual({ id: "s1", polygon, drop: 250, state: "existing" });
    const line = [pt(0, 0), pt(500, 0), pt(900, 0)];
    expect(errorOf([{ op: "soffit.set", id: "s1", patch: { polygon: line } }], ele()).code).toBe(
      "SOFFIT_DEGENERATE",
    );
  });

  it("equipment.set mantiene provisional = sin catálogo", () => {
    const set = (patch: Extract<Op, { op: "equipment.set" }>["patch"]): Op => ({
      op: "equipment.set",
      id: "e1",
      patch,
    });
    const known = run(simple(), [set({ catalog_id: "cat-1", height: null })]);
    expect(known.equipment.e1).toMatchObject({ catalog_id: "cat-1", provisional: false });
    expect(known.equipment.e1).not.toHaveProperty("height");
    expect(run(known, [set({ catalog_id: null })]).equipment.e1).toMatchObject({
      provisional: true,
    });
  });

  it("una pieza no se apoya en algo que no existe ni en sí misma", () => {
    const attach = (to: string): Op => ({
      op: "equipment.set",
      id: "e2",
      patch: { attach: { to: { kind: "equipment", equipment_id: to }, gap: 0 } },
    });
    expect(errorOf([attach("e9")], simple()).code).toBe("NOT_FOUND");
    expect(errorOf([attach("e2")], simple()).code).toBe("INVALID_ENTITY");
    // e3 ya está apoyada en e2.
    expect(errorOf([attach("e3")], simple()).code).toBe("INVALID_ENTITY");
  });

  it("opening.move cambia de muro con el mismo id; si no cabe, falla", () => {
    const doc = run(simple(), [{ op: "opening.move", id: "v1", wall_id: "w2", offset: 300 }]);
    expect(doc.openings.v1).toEqual({ ...simple().openings.v1, wall_id: "w2", offset: 300 });
    const out: Op = { op: "opening.move", id: "v1", wall_id: "w2", offset: 3000 };
    expect(errorOf([out], simple()).code).toBe("OPENING_OUT_OF_WALL");
    const over: Op = { op: "opening.move", id: "v1", wall_id: "w3", offset: 600 };
    expect(errorOf([over], simple()).code).toBe("OPENING_OVERLAP");
  });

  it("opening.set y wall.set borran un dato opcional con null", () => {
    const doc = run(simple(), [
      { op: "opening.set", id: "p1", patch: { swing: null, head: null } },
      { op: "wall.set", id: "w1", patch: { height: 2400 } },
      { op: "wall.set", id: "w1", patch: { height: null } },
    ]);
    expect(doc.openings.p1).not.toHaveProperty("swing");
    expect(doc.openings.p1).not.toHaveProperty("head");
    expect(doc.walls.w1).not.toHaveProperty("height");
  });
});

describe("lo apoyado sigue a su muro", () => {
  const cornerSoffit = (): Doc =>
    build(
      [
        {
          op: "soffit.set",
          id: "s1",
          patch: { attach: { to: { kind: "corner", wall_a: "w1", wall_b: "w6" }, gap: 0 } },
        },
      ],
      ele(),
    );

  it("el equipo se mueve con el muro, y la campana con el equipo", () => {
    const doc = run(simple(), [{ op: "wall.move", id: "w2", delta: { x: 300, y: 0 } }]);
    expect(doc.equipment.e2?.position).toEqual(pt(4900, 1400));
    expect(doc.equipment.e3?.position).toEqual(pt(4800, 1400));
    expect(doc.equipment.e1).toEqual(simple().equipment.e1);
  });

  it("si el muro engorda, el equipo se corre con la cara; si se alarga, se queda", () => {
    const thick = run(simple(), [{ op: "wall.set", id: "w2", patch: { thickness: 250 } }]);
    expect(thick.equipment.e2?.position).toEqual(pt(4550, 1400));
    const long = run(simple(), [{ op: "wall.move", id: "w1", delta: { x: 0, y: -500 } }]);
    expect(long.equipment.e2).toEqual(simple().equipment.e2);
  });

  it("si el muro gira, el equipo gira con él y sigue pegado", () => {
    const doc = run(simple(), [{ op: "wall.set", id: "w2", patch: { b: pt(5475, 4075) } }]);
    const turned = doc.equipment.e2;
    expect(turned?.rotation).toBeCloseTo(90 - (Math.atan2(400, 4150) * 180) / Math.PI, 6);
    expect(validate(doc).filter((w) => w.ids.includes("e2") && w.ids.includes("w2"))).toEqual([]);
  });

  it("la cenefa de esquina sigue a la esquina cuando se corre cualquiera de los dos muros", () => {
    const moved = run(cornerSoffit(), [
      { op: "wall.move", id: "w1", delta: { x: 0, y: -200 } },
      { op: "wall.move", id: "w6", delta: { x: 100, y: 0 } },
    ]);
    expect(moved.soffits.s1?.polygon).toEqual([pt(100, -200), pt(1000, -200), pt(100, 700)]);
  });

  it("si ya no calza, se suelta, se avisa y no se mueve", () => {
    const short: Op[] = [{ op: "wall.set", id: "w2", patch: { b: pt(5075, 1000) } }];
    const doc = run(simple(), short);
    expect(doc.equipment.e2?.position).toEqual(simple().equipment.e2?.position);
    expect(doc.equipment.e2).not.toHaveProperty("attach");
    expect(noticesOf(simple(), short)).toEqual([
      { code: "DETACHED", ids: ["e2"], message: expect.stringMatching(/^La cocina 4 platos/) },
    ]);
    const open: Op[] = [{ op: "wall.set", id: "w1", patch: { a: pt(2000, -75) } }];
    const corner = run(cornerSoffit(), open);
    expect(corner.soffits.s1?.polygon).toEqual(ele().soffits.s1?.polygon);
    expect(noticesOf(cornerSoffit(), open)).toHaveLength(1);
  });

  it("mover la pieza actualiza la distancia al muro, y devolverla deja todo igual", () => {
    const away: Op = { op: "equipment.move", id: "e2", position: pt(4100, 1400) };
    const doc = run(simple(), [away]);
    expect(doc.equipment.e2?.attach?.gap).toBe(500);
    expect(doc.equipment.e3?.position).toEqual(pt(4000, 1400));
    const back = build([{ ...away, position: pt(4600, 1400) }], doc);
    expect(canonicalJson(back)).toBe(canonicalJson(simple()));
  });

  it("borrar el muro o el equipo de apoyo suelta lo que se apoyaba, sin moverlo", () => {
    const noWall = run(simple(), [{ op: "wall.delete", id: "w2" }]);
    expect(noWall.equipment.e2).not.toHaveProperty("attach");
    const noHost = run(simple(), [{ op: "equipment.remove", id: "e2" }]);
    const { attach: _attach, ...hood } = simple().equipment.e3!;
    void _attach;
    expect(noHost.equipment.e3).toEqual(hood);
  });
});

describe("validate con alturas", () => {
  const codes = (doc: Doc) => validate(doc).map((w) => `${w.code} ${w.ids.join(",")}`);

  it.each(FIXTURE_NAMES)("%s no tiene ningún error que impida construir", (name) => {
    const allowed = ["AISLE_TOO_NARROW", "DOOR_BLOCKED_BY_EQUIPMENT"];
    expect(validate(fixture(name)).filter((w) => !allowed.includes(w.code))).toEqual([]);
  });

  it("avisa de lo que no cabe bajo el cielo, también si es inclinado o curvo", () => {
    const low = build([{ op: "level.set", patch: { ceiling_h: 1900 } }], simple());
    expect(codes(low)).toEqual(
      expect.arrayContaining([
        "EQUIPMENT_ABOVE_CEILING e3",
        "OPENING_ABOVE_CEILING p1",
        "OPENING_ABOVE_CEILING v1",
      ]),
    );
    const tall = (y: number): Doc =>
      build(
        [
          {
            op: "equipment.place",
            id: "e9",
            label: "Cámara",
            position: pt(1000, y),
            rotation: 0,
            height: 2900,
          },
        ],
        ele(),
      );
    expect(codes(tall(1000))).toContain("EQUIPMENT_ABOVE_CEILING e9");
    expect(codes(tall(4100))).not.toContain("EQUIPMENT_ABOVE_CEILING e9");
    const vault = fixture("comedor-boveda");
    vault.equipment.e2!.base_z = 2100;
    expect(codes(vault)).toContain("EQUIPMENT_ABOVE_CEILING e2");
  });

  it("no opina de lo que no se sabe", () => {
    const doc = simple();
    doc.level = {};
    expect(codes(doc).filter((code) => code.includes("CEILING"))).toEqual([]);
    const noBase = build([{ op: "equipment.set", id: "e3", patch: { base_z: null } }], simple());
    expect(codes(noBase)).not.toContain("EQUIPMENT_ABOVE_CEILING e3");
  });

  it("avisa de una cenefa más baja que el cielo y de un vano al revés", () => {
    const doc = build(
      [
        { op: "soffit.set", id: "s1", patch: { drop: 2600 } },
        { op: "opening.set", id: "v1", patch: { sill: 2100 } },
      ],
      ele(),
    );
    expect(codes(doc)).toEqual(
      expect.arrayContaining(["SOFFIT_TOO_DEEP s1", "OPENING_HEIGHTS v1"]),
    );
  });

  it("avisa de apoyos, cielos y datos que apuntan a algo que no existe", () => {
    const doc = ele();
    doc.soffits.s1!.attach = { to: { kind: "corner", wall_a: "w1", wall_b: "w99" }, gap: 0 };
    doc.ceilings.c1!.space_id = "r9";
    doc.facts["z1.width"] = { source: "import", sure: "read" };
    expect(codes(doc).filter((code) => code.startsWith("REF"))).toEqual([
      "REF_NOT_FOUND c1,r9",
      "REF_NOT_FOUND s1,w99",
      "REF_NOT_FOUND z1.width",
    ]);
  });

  it("dos equipos a distinta altura no chocan, y lo que se retira no estorba", () => {
    const shelf: Op = {
      op: "equipment.place",
      id: "e9",
      label: "Mueble alto",
      position: pt(2500, 350),
      rotation: 0,
      footprint: { w: 1500, d: 350 },
      base_z: 1500,
      height: 700,
    };
    expect(codes(build([shelf], simple()))).not.toContain("EQUIPMENT_OVERLAP e1,e9");
    const low = { ...shelf, base_z: 500 } as Op;
    expect(codes(build([low], simple()))).toContain("EQUIPMENT_OVERLAP e1,e9");
    const retired = { op: "equipment.set", id: "e9", patch: { state: "demolish" } } as Op;
    expect(codes(build([low, retired], simple()))).not.toContain("EQUIPMENT_OVERLAP e1,e9");
  });
});

describe("propiedades de las operaciones nuevas", () => {
  /** Traduce tres números a una operación sobre lo que haya en el documento. */
  const toOp = (doc: Doc, kind: number, pick: number, size: number): Op => {
    const idOf = (record: object): string => {
      const ids = Object.keys(record).sort();
      return ids[pick % Math.max(1, ids.length)] ?? "ninguno";
    };
    const at = pt((size * 7) % 6000, (size * 13) % 4500);
    const optional = pick % 3 === 0 ? null : size;
    const options: Op[] = [
      { op: "wall.move", id: idOf(doc.walls), delta: pt((size % 600) - 300, (pick % 600) - 300) },
      { op: "wall.set", id: idOf(doc.walls), patch: { thickness: 50 + (size % 300) } },
      { op: "wall.delete", id: idOf(doc.walls) },
      { op: "equipment.move", id: idOf(doc.equipment), position: at, rotation: pick % 360 },
      { op: "equipment.set", id: idOf(doc.equipment), patch: { height: optional } },
      { op: "equipment.set", id: idOf(doc.equipment), patch: { footprint: { w: size, d: 700 } } },
      {
        op: "equipment.set",
        id: idOf(doc.equipment),
        patch: { attach: { to: { kind: "wall", wall_id: idOf(doc.walls) }, gap: pick % 50 } },
      },
      { op: "equipment.remove", id: idOf(doc.equipment) },
      { op: "soffit.set", id: idOf(doc.soffits), patch: { drop: size, state: "new" } },
      {
        op: "soffit.add",
        polygon: [at, pt(at.x + 900, at.y), pt(at.x, at.y + size)],
        drop: 300,
        attach: { to: { kind: "wall", wall_id: idOf(doc.walls) }, gap: 0 },
      },
      { op: "opening.move", id: idOf(doc.openings), wall_id: idOf(doc.walls), offset: size },
      { op: "space.add", name: "Zona", anchor: at },
      { op: "space.delete", id: idOf(doc.spaces) },
      { op: "ceiling.add", space_id: idOf(doc.spaces), shape: { kind: "flat", h: 2000 + size } },
      { op: "ceiling.delete", id: idOf(doc.ceilings) },
      { op: "level.set", patch: { ceiling_h: optional === null ? null : 1500 + size } },
      {
        op: "element.add",
        type: "column",
        path: [at],
        section: { kind: "round", diameter: size },
        base_z: 0,
      },
      { op: "element.set", id: idOf(doc.elements), patch: { height: optional } },
      { op: "element.delete", id: idOf(doc.elements) },
      {
        op: "fact.set",
        key: `${idOf(doc.walls)}.a`,
        fact: pick % 2 === 0 ? null : { source: "voice", sure: "read" },
      },
    ];
    return options[kind % options.length] as Op;
  };

  it("deshacer es exacto y el plano siempre cumple el contrato y no apunta a nada borrado", () => {
    const accepted = new Set<string>();
    const step = fc.tuple(fc.nat(19), fc.nat(1000), fc.integer({ min: 50, max: 3000 }));
    fc.assert(
      fc.property(
        fc.constantFrom(...FIXTURE_NAMES),
        fc.array(step, { minLength: 5, maxLength: 20 }),
        (name, steps) => {
          let doc = fixture(name);
          for (const [kind, pick, size] of steps) {
            const op = toOp(doc, kind, pick, size);
            if (!apply(doc, [op]).ok) continue;
            accepted.add(op.op);
            doc = run(doc, [op]);
          }
          expect(validate(doc).filter((w) => w.code === "REF_NOT_FOUND")).toEqual([]);
        },
      ),
      { seed: 20261222, numRuns: 150 },
    );
    // Todas las operaciones se probaron de verdad, no solo se rechazaron.
    expect(accepted.size).toBe(18);
  });
});
