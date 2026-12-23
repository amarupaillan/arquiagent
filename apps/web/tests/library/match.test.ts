import type { Op } from "@arquiagent/ops-schema";
import { apply, type Doc, emptyDoc, resolveCommand } from "@arquiagent/plan-core";
import { describe, expect, it } from "vitest";

import { addPieces, type NewPiece } from "../../lib/library/add";
import { GENERIC } from "../../lib/library/kinds";
import { matchLibrary } from "../../lib/library/match";
import { sayProduct } from "../../lib/library/say";
import type { Product } from "../../lib/library/types";
import { PLAN_VIEW, runCommands } from "../../lib/plans/run-command";

const of = (kind: string): Product => GENERIC.find((item) => item.id === `base:${kind}`)!;
const rack: Product = {
  ...of("wall_shelf"),
  id: "own-1",
  tag: "own",
  generic: false,
  category: "repisa",
  name: "Repisa de rejilla 1200 × 300",
  dims: { w: 1200, d: 300, h: 400 },
  component: { parts: { shelf: { surface: { kind: "grid" } } } },
};
const older: Product = { ...rack, id: "own-2", name: "Repisa 1200 × 300", component: undefined };
const unox: Product = {
  ...of("combi_oven"),
  id: "unox",
  tag: "certified",
  generic: false,
  name: "XEVC-0711 Combi Oven",
  brand: "Unox",
  model: "XEVC-0711",
  dims: { w: 750, d: 783, h: 843 },
};
const wall = (id: string, a: [number, number], b: [number, number]): Op => ({
  op: "wall.add",
  id,
  a: { x: a[0], y: a[1] },
  b: { x: b[0], y: b[1] },
  thickness: 100,
  kind: "existing",
});
const room: Op[] = [
  wall("n", [0, 0], [5000, 0]),
  wall("e", [5000, 0], [5000, 4000]),
  wall("s", [5000, 4000], [0, 4000]),
  wall("w", [0, 4000], [0, 0]),
];
type Place = Extract<Op, { op: "equipment.place" }>;
const put = (more: Partial<Place>): Place => ({
  op: "equipment.place",
  id: "e1",
  label: "repisa",
  position: { x: 2500, y: 200 },
  rotation: 0,
  footprint: { w: 1190, d: 300 },
  ...more,
});
const placed = (ops: readonly Op[], doc: Doc = emptyDoc()) => {
  const done = apply(doc, ops);
  if (!done.ok) throw new Error(done.error.message);
  return done.value;
};
const match = (ops: Op[], products: Product[], doc = emptyDoc()) => {
  const { ops: next, said } = matchLibrary(doc, ops, products);
  const after = placed(next, doc);
  return { piece: after.equipment["e1"]!, facts: after.facts, said, ops: next };
};

describe("primero la librería", () => {
  it("usa el propio que calza, con sus partes y la medida que dibujó la persona", () => {
    const { piece, said } = match([...room, put({})], [rack, ...GENERIC]);
    expect(piece).toMatchObject({
      label: "repisa",
      library_id: "own-1",
      component: rack.component,
      footprint: { w: 1190, d: 300 },
      provisional: true,
    });
    expect(piece).not.toHaveProperty("catalog_id");
    expect(said).toBe("Usé «Repisa de rejilla 1200 × 300» de su librería.");
  });

  it("una medida supuesta no es de nadie: vale la del componente", () => {
    const fact: Op = {
      op: "fact.set",
      key: "e1.footprint",
      fact: { source: "sketch", sure: "assumed" },
    };
    expect(match([...room, put({}), fact], [rack]).piece.footprint).toEqual({ w: 1200, d: 300 });
  });

  it("no toca lo que no calza", () => {
    const cases: Array<[string, Partial<Place>]> = [
      ["ancho", { footprint: { w: 1170, d: 300 } }],
      ["alto", { height: 600 }],
      ["tipo", { label: "mesón" }],
      ["montaje", { mount: "floor" }],
      ["partes", { component: { parts: { shelf: { surface: { kind: "bars" } } } } }],
      ["ya es un producto", { catalog_id: "otro" }],
      ["ya estaba en el local", { state: "existing" }],
    ];
    for (const [name, change] of cases) {
      const ops = [...room, put(change)];
      expect(matchLibrary(emptyDoc(), ops, [rack]), name).toEqual({ ops, said: "" });
    }
  });

  it("entre varios propios: el idéntico, el que ya está en el plano, el más nuevo", () => {
    expect(match([...room, put({})], [rack, older]).piece.library_id).toBe("own-1");
    const exact = put({ footprint: { w: 1200, d: 300 } });
    expect(match([...room, exact], [rack, older]).piece.library_id).toBe("own-2");
    const doc = placed([
      ...room,
      put({ id: "e0", library_id: "own-2", position: { x: 2500, y: 3000 } }),
    ]);
    expect(match([put({})], [rack, older], doc).piece.library_id).toBe("own-2");
  });

  const oven = put({
    label: "horno combi",
    footprint: { w: 760, d: 780 },
    position: { x: 2500, y: 440 },
    attach: { to: { kind: "wall", wall_id: "n" }, gap: 0 },
  });
  it("un único certificado va con su ficha y la espalda en su lugar", () => {
    const { piece, facts, said } = match([...room, oven], [unox, ...GENERIC]);
    expect(piece).toMatchObject({
      catalog_id: "unox",
      label: "Horno combi Unox XEVC-0711",
      footprint: { w: 750, d: 783 },
      height: 843,
      provisional: false,
      position: { x: 2500, y: 441.5 },
    });
    expect(facts["e1.footprint"]).toMatchObject({ source: "catalog", ref: "unox" });
    expect(said).toBe("Usé «Horno combi Unox XEVC-0711» de su librería.");
  });

  it("entre dos certificados no elige, y otra marca no es esa", () => {
    const ops = [...room, oven];
    const two = [unox, { ...unox, id: "otro", model: "XEVC-0712" }];
    expect(matchLibrary(emptyDoc(), ops, two).said).toBe("");
    const rational = [...room, { ...oven, label: "horno combi Rational" }];
    expect(matchLibrary(emptyDoc(), rational, [unox]).ops).toEqual(rational);
  });

  it("los quemadores que dijo tienen que ser los del producto", () => {
    const range: Product = {
      ...of("range"),
      id: "own-3",
      tag: "ai",
      generic: false,
      name: "Cocina 6 quemadores 900 × 800",
    };
    const stove = put({ footprint: { w: 900, d: 800 }, position: { x: 2500, y: 460 } });
    const four = [...room, { ...stove, label: "cocina 4 quemadores" }];
    expect(matchLibrary(emptyDoc(), four, [range]).said).toBe("");
    expect(match([...room, { ...stove, label: "cocina" }], [range]).piece.label).toBe(
      "Cocina 6 quemadores",
    );
  });

  it("si con el producto deja de caber, queda como venía", () => {
    const tight = put({
      ...oven,
      footprint: { w: 750, d: 770 },
      position: { x: 2500, y: 435 },
    });
    const block = put({
      id: "e2",
      label: "mesón",
      footprint: { w: 2000, d: 700 },
      position: { x: 2500, y: 820 + 350 },
    });
    const ops = [...room, tight, block];
    expect(matchLibrary(emptyDoc(), ops, [unox])).toEqual({ ops, said: "" });
  });
});

describe("agrega un…", () => {
  const input = (products: Product[]) => {
    let count = 0;
    return {
      doc: placed(room),
      view: PLAN_VIEW,
      selected: [],
      products,
      newId: () => `e-${(count += 1)}`,
    };
  };
  const run = (answer: ReturnType<typeof addPieces>) => {
    if (answer?.kind !== "commands") throw new Error(JSON.stringify(answer));
    const ran = runCommands(placed(room), answer.commands, PLAN_VIEW, resolveCommand);
    if (ran.kind !== "ops") throw new Error(JSON.stringify(ran));
    return { piece: Object.values(ran.doc.equipment)[0]!, said: ran.said };
  };
  const wallUp = { kind: "side", side: "up" } as const;

  it("lo que entendió la IA sale de la librería y lo dice", () => {
    const piece: NewPiece = { what: "repisa", kind: "wall_shelf", width: 1200, place: wallUp };
    const { piece: put, said } = run(addPieces(input([rack, ...GENERIC]), [piece]));
    expect(put).toMatchObject({ library_id: "own-1", component: rack.component });
    expect(said).toContain("Usé «Repisa de rejilla» de su librería.");
  });

  it("también cuando se llama distinto", () => {
    const piece: NewPiece = {
      what: "gratinador",
      kind: "salamander",
      width: 700,
      depth: 450,
      place: wallUp,
    };
    const own: Product = {
      ...of("salamander"),
      id: "own-4",
      tag: "ai",
      generic: false,
      name: "Salamandra 700 × 450, de cobre",
      component: { material: "cobre", parts: {} },
    };
    expect(run(addPieces(input([own, ...GENERIC]), [piece])).piece.library_id).toBe("own-4");
  });

  it("sin IA: por su nombre o su medida, y con varias toma la más nueva sin preguntar", () => {
    const say = (said: string, products: Product[]) =>
      run(sayProduct({ ...input(products), said })).piece;
    const all = [rack, older, ...GENERIC];
    expect(say("pon una repisa de rejilla en el muro de arriba", all).library_id).toBe("own-1");
    expect(say("pon una repisa de 1,20 en el muro de arriba", all).library_id).toBe("own-1");
    // A secas es la de siempre.
    const long = { ...of("counter"), id: "own-5", tag: "own", generic: false } as const;
    const counter: Product = {
      ...long,
      name: "Mesón 3000 × 700",
      dims: { w: 3000, d: 700, h: 900 },
    };
    expect(say("pon un mesón en el muro de arriba", [counter, ...GENERIC])).toMatchObject({
      footprint: { w: 1500 },
    });
  });
});
