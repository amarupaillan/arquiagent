import type { Command, Hit, PlanDoc } from "@arquiagent/plan-contract";
import { apply, emptyDoc, resolveCommand } from "@arquiagent/plan-core";
import type { Equipment } from "@arquiagent/ops-schema";
import { describe, expect, it } from "vitest";

import { addPieces, type NewPiece } from "../../lib/library/add";
import { GENERIC } from "../../lib/library/kinds";
import { asksProduct, type Said, sayProduct } from "../../lib/library/say";
import type { Product } from "../../lib/library/types";
import { PLAN_VIEW, runCommands } from "../../lib/plans/run-command";

/** Recinto de 5 × 4 m con una cocina contra el muro de arriba. */
function room(): PlanDoc {
  const wall = (id: string, a: [number, number], b: [number, number]) =>
    ({
      op: "wall.add",
      id,
      a: { x: a[0], y: a[1] },
      b: { x: b[0], y: b[1] },
      thickness: 100,
      kind: "existing",
    }) as const;
  const built = apply(emptyDoc(), [
    wall("n", [0, 0], [5000, 0]),
    wall("e", [5000, 0], [5000, 4000]),
    wall("s", [5000, 4000], [0, 4000]),
    wall("w", [0, 4000], [0, 0]),
    {
      op: "equipment.place",
      id: "stove",
      label: "Cocina",
      position: { x: 2500, y: 450 },
      rotation: 0,
      footprint: { w: 900, d: 800 },
      height: 900,
      attach: { to: { kind: "wall", wall_id: "n" }, gap: 0 },
    },
  ]);
  if (!built.ok) throw new Error(built.error.message);
  return built.value;
}
const unox: Product = {
  ...GENERIC.find((item) => item.id === "base:combi_oven")!,
  id: "11111111-1111-4111-8111-111111111111",
  name: "XEVC-0711 Combi Oven",
  brand: "Unox",
  model: "XEVC-0711",
  dims: { w: 750, d: 783, h: 843 },
  generic: false,
};
let count = 0;
interface More {
  products?: Product[];
  hit?: Hit;
  doc?: PlanDoc;
  selected?: string[];
}
const say = (said: string, more: More = {}) =>
  sayProduct({
    said,
    doc: more.doc ?? room(),
    view: PLAN_VIEW,
    hit: more.hit,
    selected: more.selected ?? [],
    products: more.products ?? [unox, ...GENERIC],
    newId: () => `e-${(count += 1)}`,
  });
const run = (commands: readonly Command[], doc = room()): Equipment => {
  const ran = runCommands(doc, commands, PLAN_VIEW, resolveCommand);
  if (ran.kind !== "ops") throw new Error(JSON.stringify(ran));
  const piece = Object.values(ran.doc.equipment).find((item) => item.id.startsWith("e-"));
  if (!piece) throw new Error("no puso nada");
  return piece;
};
const placed = (answer: Said | null): Equipment => {
  if (answer?.kind !== "commands") throw new Error(JSON.stringify(answer));
  return run(answer.commands);
};

describe("hablarle a la librería", () => {
  it("contra el muro que se nombra, de espalda", () => {
    const piece = placed(say("Pon un horno Unox contra el muro de la derecha."));
    expect(piece).toMatchObject({ catalog_id: unox.id, label: "Horno combi Unox XEVC-0711" });
    expect(piece.attach?.to).toEqual({ kind: "wall", wall_id: "e" });
    expect(piece.position.x).toBeCloseTo(4950 - 783 / 2, 0);
    expect(placed(say("agrégame otro horno en la pared del fondo")).attach?.to).toMatchObject({
      wall_id: "n",
    });
  });

  it("no lo deja encima de lo que ya está", () => {
    const { position } = placed(say("pon un horno en el muro de arriba"));
    expect(Math.abs(position.x - 2500)).toBeGreaterThanOrEqual((900 + 750) / 2 - 5);
  });

  it("donde tocó, si dijo acá", () => {
    const hit: Hit = { entity_id: "w", point: { x: 60, y: 2000, z: 0 } };
    expect(placed(say("pon un horno acá", { hit })).attach?.to).toMatchObject({ wall_id: "w" });
  });

  it("con dos recintos que se llaman igual, solo si se sabe de cuál habla", () => {
    const doc = room();
    const bath = (id: string, x: number) =>
      ({ id, name: "Baño", anchor: { x, y: 2000 } }) as PlanDoc["spaces"][string];
    doc.spaces = { b1: bath("b1", 1000), b2: bath("b2", 4000) };
    const input = { said: "pon un horno en el baño", doc, view: PLAN_VIEW, selected: [] };
    const more = { products: [unox, ...GENERIC], newId: () => "e-1" };
    expect(sayProduct({ ...input, ...more })).toBeNull();
    expect(sayProduct({ ...input, ...more, space: "b2" })).not.toBeNull();
  });

  it("al lado de otra pieza, con las espaldas parejas", () => {
    const right = placed(say("pon un horno a la derecha de la cocina"));
    expect(right.position.x).toBeCloseTo(2500 + 450 + 375, 0);
    expect(right.position.y).toBeCloseTo(50 + 783 / 2, 0);
    expect(placed(say("pon un horno a la izquierda de la cocina")).position.x).toBeLessThan(2500);
    expect(placed(say("pon un horno al lado de la cocina")).position.x).not.toBe(2500);
  });

  it("junto a una pieza de costado pregunta si más arriba o más abajo", () => {
    const doc = room();
    const stove = doc.equipment.stove!;
    doc.equipment.stove = {
      ...stove,
      position: { x: 450, y: 2000 },
      rotation: 270,
      attach: { to: { kind: "wall", wall_id: "w" }, gap: 0 },
    };
    const answer = say("pon un horno a la derecha de la cocina", { doc });
    if (answer?.kind !== "question") throw new Error(JSON.stringify(answer));
    expect(answer.options.map((option) => option.label).sort()).toEqual([
      "Más abajo",
      "Más arriba",
    ]);
  });

  it("no confunde un horno con otro", () => {
    const doc = room();
    doc.equipment.stove = { ...doc.equipment.stove!, label: "Horno de convección" };
    expect(say("pon una freidora al lado del horno combi", { doc })).toBeNull();
    expect(say("pon una freidora al lado del horno", { doc })?.kind).toBe("commands");
  });

  it("una campana va encima de la cocina; un horno de piso, no", () => {
    const { position } = placed(say("agrega una campana sobre la cocina"));
    expect(position.x).toBe(2500);
    expect(say("pon un horno sobre la cocina")).toBeNull();
  });

  it("sin lugar, pregunta con respuestas que sirven de un toque", () => {
    for (const phrase of ["pon un horno unox", "pon un horno unox acá"]) {
      const answer = say(phrase);
      if (answer?.kind !== "question") throw new Error(JSON.stringify(answer));
      expect(answer.options.map((option) => option.label)).toEqual([
        "Contra el muro de arriba",
        "Contra el muro de abajo",
        "Contra el muro de la izquierda",
        "Contra el muro de la derecha",
      ]);
      for (const { command } of answer.options) expect(run([command]).label).toContain("Unox");
    }
  });

  it("si hay varios pregunta cuál, y lo guardado manda sobre lo genérico", () => {
    const answer = say("pon un horno en el muro de abajo", { products: [...GENERIC] });
    expect(answer).toMatchObject({
      kind: "question",
      text: "¿Cuál pongo?",
      options: [{ label: "Horno combi" }, { label: "Horno de convección" }],
    });
    expect(placed(say("pon un horno en el muro de abajo")).catalog_id).toBe(unox.id);
    expect(placed(say("pon un mesón en el muro de abajo")).label).toBe("Mesón");
  });

  it("sin medidas o sin espacio lo dice", () => {
    const blank = { ...unox, dims: null };
    expect(say("pon un horno unox", { products: [blank] })).toMatchObject({
      kind: "cannot",
      message: expect.stringContaining("Faltan sus medidas") as string,
    });
    const long = { ...unox, dims: { w: 4950, d: 700, h: 900 } };
    expect(say("pon un horno en el muro de la derecha", { products: [long] })?.kind).toBe("cannot");
  });

  it("lo que no entiende entero sigue su camino", () => {
    for (const phrase of [
      "pon la campana más a la derecha",
      "no pongas un horno acá",
      "pon un horno y una campana en el muro de arriba",
      "pon un horno Rational en el muro de arriba",
      "pon un horno a 50 del muro de la derecha",
      "agrega un muro acá",
      "agrega una puerta en el muro de la derecha",
      "pon un horno al lado de la freidora",
      "pon dos hornos",
      "corre el horno 50 a la derecha",
      "¿pongo un horno acá?",
      "pon un",
    ]) {
      expect(say(phrase), phrase).toBeNull();
    }
    expect(asksProduct("corre la campana 50")).toBe(false);
  });

  it("sin muros no se cae", () => {
    expect(say("pon un horno en el muro de arriba", { doc: emptyDoc() })?.kind).toBe("cannot");
    expect(say("pon un horno al medio", { doc: emptyDoc() })).toBeNull();
  });
});

const GENERICS = { products: [...GENERIC] };

describe("con sus medidas", () => {
  it.each<[string, { w: number; d: number }, number]>([
    ["pon una freidora de 40 en el muro de abajo", { w: 400, d: 800 }, 900],
    ["pon un mesón de 1,50 por 70 en el muro de abajo", { w: 1500, d: 700 }, 900],
    ["pon un mesón de uno cincuenta por setenta en el muro de abajo", { w: 1500, d: 700 }, 900],
    [
      "pon un mesón de 2 metros de largo y 80 de fondo en el muro de abajo",
      { w: 2000, d: 800 },
      900,
    ],
    ["agrega un mesón de 120 x 60 x 85 en el muro de abajo", { w: 1200, d: 600 }, 850],
    ["pon un mesón de 85 de alto en el muro de abajo", { w: 1500, d: 700 }, 850],
  ])("%s", (said, footprint, height) => {
    expect(placed(say(said, GENERICS))).toMatchObject({ footprint, height });
  });

  it("lo que dijo queda como dicho y lo demás como supuesto", () => {
    const facts = (said: string) => {
      const answer = say(said, GENERICS);
      if (answer?.kind !== "commands") throw new Error(JSON.stringify(answer));
      const ran = runCommands(room(), answer.commands, PLAN_VIEW, resolveCommand);
      if (ran.kind !== "ops") throw new Error(JSON.stringify(ran));
      const [id = ""] = Object.keys(ran.doc.equipment).filter((item) => item.startsWith("e-"));
      return [ran.doc.facts[`${id}.footprint`]?.sure, ran.doc.facts[`${id}.height`]?.sure];
    };
    expect(facts("pon un mesón de 150 por 70 en el muro de abajo")).toEqual([
      "verified",
      "assumed",
    ]);
    expect(facts("pon un mesón de 150 en el muro de abajo")).toEqual(["assumed", "assumed"]);
  });

  it("un producto de verdad no cambia de medida: si no calza, va uno genérico", () => {
    expect(placed(say("pon un horno combi de 75 en el muro de abajo")).catalog_id).toBe(unox.id);
    const other = placed(say("pon un horno combi de 90 en el muro de abajo"));
    expect(other).toMatchObject({ label: "Horno combi", footprint: { w: 900 } });
    expect(other.catalog_id).toBeUndefined();
  });

  it("los platos y las tazas quedan en el nombre, que es de donde sale su forma", () => {
    expect(placed(say("pon una cocina de 4 platos en el muro de abajo", GENERICS)).label).toBe(
      "Cocina 4 platos",
    );
    expect(
      placed(say("pon un lavafondos de dos tazas de 1,60 en el muro de abajo", GENERICS)),
    ).toMatchObject({ label: "Lavafondos 2 tazas", footprint: { w: 1600 } });
  });

  it("una medida que no se entiende no se adivina", () => {
    expect(say("pon un mesón de 300 en el muro de abajo", GENERICS)).toBeNull();
    expect(say("pon un mesón a 50 del muro de abajo", GENERICS)).toBeNull();
  });
});

describe("con algo elegido", () => {
  const near = (said: string) => placed(say(said, { ...GENERICS, selected: ["stove"] }));

  it("«al lado» y «a la derecha» son de lo elegido", () => {
    expect(near("pon una freidora al lado").position.x).toBeCloseTo(2500 + 450 + 200, 0);
    expect(near("pon una freidora a la izquierda").position.x).toBeCloseTo(2500 - 450 - 200, 0);
    expect(near("pon una freidora al lado de esta").position.x).toBeCloseTo(3150, 0);
    expect(near("pon una freidora de 60 a la derecha de esta cocina").position.x).toBeCloseTo(
      3250,
      0,
    );
    expect(near("ponme una campana encima").position.x).toBe(2500);
    expect(say("pon una freidora al lado", GENERICS)).toBeNull();
  });

  it("un muro elegido es el lugar", () => {
    const wall = { ...GENERICS, selected: ["e"] };
    for (const said of ["pon un mesón", "pon un mesón contra este muro"]) {
      expect(placed(say(said, wall)).attach?.to, said).toMatchObject({ wall_id: "e" });
    }
  });

  it("sin decir dónde, al lado de lo elegido es la primera respuesta", () => {
    const answer = say("pon una freidora", { ...GENERICS, selected: ["stove"] });
    if (answer?.kind !== "question") throw new Error(JSON.stringify(answer));
    expect(answer.options[0]?.label).toBe("Al lado de «Cocina»");
  });
});

describe("con dos recintos", () => {
  /** El mismo recinto partido en dos: cocina a la izquierda y bodega a la derecha. */
  const split = (): PlanDoc => {
    const built = apply(room(), [
      {
        op: "wall.add",
        id: "m",
        a: { x: 3200, y: 0 },
        b: { x: 3200, y: 4000 },
        thickness: 100,
        kind: "existing",
      },
      { op: "space.add", id: "r1", name: "Cocina", anchor: { x: 1500, y: 2500 } },
      { op: "space.add", id: "r2", name: "Bodega", anchor: { x: 4000, y: 2500 } },
    ]);
    if (!built.ok) throw new Error(built.error.message);
    return built.value;
  };
  const inside = (said: string, more: More = {}) => {
    const answer = say(said, { ...GENERICS, doc: split(), ...more });
    if (answer?.kind !== "commands") throw new Error(JSON.stringify(answer));
    return run(answer.commands, split());
  };

  it.each([
    "pon un mesón de 1,20 en el muro de abajo de la bodega",
    "pon un mesón de 1,20 en la bodega contra el muro de abajo",
    "pon un mesón de 1,20 contra el muro de abajo en la bodega",
  ])("%s", (said) => {
    const piece = inside(said);
    expect(piece.attach?.to).toMatchObject({ wall_id: "s" });
    expect(piece.position.x).toBeGreaterThan(3250 + 600 - 5);
  });

  it("la derecha de la cocina es el muro del medio, y «al lado de la cocina», el equipo", () => {
    expect(inside("pon un mesón en la pared de la derecha de la cocina").attach?.to).toMatchObject({
      wall_id: "m",
    });
    expect(inside("pon una freidora de 30 al lado de la cocina").position.y).toBeLessThan(600);
  });
});

describe("lo que entendió la IA", () => {
  const add = (pieces: NewPiece[], more: More = {}) =>
    addPieces(
      {
        doc: more.doc ?? room(),
        view: PLAN_VIEW,
        hit: more.hit,
        selected: more.selected ?? [],
        products: more.products ?? [...GENERIC],
        newId: () => `e-${(count += 1)}`,
      },
      pieces,
    );
  const south = { kind: "wall", wall_id: "s" } as const;

  it("pone lo pedido con el nombre que él usó y la forma más parecida", () => {
    const piece = placed(
      add([{ what: "mesa pizzera", kind: "counter", width: 1400, place: south }]),
    );
    expect(piece).toMatchObject({ label: "Mesa pizzera", footprint: { w: 1400, d: 700 } });
    expect(piece.attach?.to).toMatchObject({ wall_id: "s" });
    // La maqueta no conoce la palabra: la forma sale de la categoría.
    expect(placed(add([{ what: "tandoor", kind: "convection_oven", place: south }]))).toMatchObject(
      {
        label: "Tandoor",
        category: "horno de convección",
      },
    );
  });

  it("lo guardado en la librería manda", () => {
    const piece = placed(
      add([{ what: "horno unox", kind: "combi_oven", place: south }], {
        products: [unox, ...GENERIC],
      }),
    );
    expect(piece.catalog_id).toBe(unox.id);
  });

  it("de lo que no tiene forma pide las medidas, y con ellas pone una caja", () => {
    expect(add([{ what: "máquina rara", kind: "unknown", place: south }])).toEqual({
      kind: "question",
      text: "No tengo la forma de «Máquina rara». ¿Cuánto mide de ancho y de fondo? Va como una caja con esas medidas.",
      options: [],
    });
    expect(
      placed(
        add([{ what: "máquina rara", kind: "unknown", width: 600, depth: 500, place: south }]),
      ),
    ).toMatchObject({ label: "Máquina rara", footprint: { w: 600, d: 500 }, height: 900 });
  });

  it("varias a la vez, cada una donde queda espacio", () => {
    const answer = add([
      { what: "freidora", kind: "fryer", place: south },
      { what: "mesón", kind: "counter", place: south },
    ]);
    if (answer?.kind !== "commands") throw new Error(JSON.stringify(answer));
    const ran = runCommands(room(), answer.commands, PLAN_VIEW, resolveCommand);
    if (ran.kind !== "ops") throw new Error(JSON.stringify(ran));
    const [a, b] = Object.values(ran.doc.equipment).filter((item) => item.id !== "stove");
    expect(Math.abs(a!.position.x - b!.position.x)).toBeGreaterThanOrEqual((400 + 1500) / 2 - 5);
  });

  it("varias que solo caben en fila parten de una punta", () => {
    const one = { what: "mesón", kind: "counter", place: south } as const;
    const answer = add([one, one, one]);
    expect(answer).toMatchObject({ kind: "commands" });
    expect(add([one, one, one, one])).toMatchObject({ kind: "cannot" });
  });

  it("al lado de una pieza o en el punto que tocó", () => {
    const beside = placed(
      add([
        { what: "freidora", kind: "fryer", place: { kind: "beside", id: "stove", side: "right" } },
      ]),
    );
    expect(beside.position.x).toBeCloseTo(3150, 0);
    const hit: Hit = { entity_id: "x", point: { x: 1500, y: 2200, z: 0 } };
    expect(
      placed(add([{ what: "mesón", kind: "counter", place: { kind: "here" } }], { hit })).position,
    ).toEqual({ x: 1500, y: 2200 });
  });

  it("una pieza o un muro que no existen no se inventan", () => {
    expect(
      add([{ what: "freidora", kind: "fryer", place: { kind: "beside", id: "nada", side: null } }]),
    ).toBeNull();
    expect(
      add([{ what: "freidora", kind: "fryer", place: { kind: "wall", wall_id: "nada" } }]),
    ).toBeNull();
  });
});
