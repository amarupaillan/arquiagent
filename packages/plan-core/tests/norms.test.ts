import { readFileSync } from "node:fs";

import type { Equipment, Op } from "@arquiagent/ops-schema";
import { describe, expect, it } from "vitest";

import {
  type Doc,
  hoodsWithoutHeight,
  KITCHEN_RULES,
  type NormIssue,
  readRules,
  reviewNorms,
  RULE_IDS,
  RULE_PROBLEMS,
  type RuleId,
} from "../src/index.ts";
import { build, fixture, pt } from "./helpers.ts";

type Place = Extract<Op, { op: "equipment.place" }>;
const place = (
  id: string,
  label: string,
  at: [number, number],
  size: [number, number] = [800, 800],
  more: Partial<Place> = {},
): Op => ({
  op: "equipment.place",
  id,
  label,
  position: pt(...at),
  rotation: 0,
  footprint: { w: size[0], d: size[1] },
  ...more,
});
const hood = (id: string, at: [number, number], size: [number, number], more = {}): Op =>
  place(id, "campana", at, size, { base_z: 2000, height: 500, ...more });
const wall = (id: string, a: [number, number], b: [number, number]): Op => ({
  op: "wall.add",
  id,
  a: pt(...a),
  b: pt(...b),
  thickness: 100,
});
const only = (doc: Doc, ...rules: RuleId[]): NormIssue[] =>
  reviewNorms(doc).filter(({ rule }) => rules.includes(rule));
const change = (doc: Doc, id: string, patch: Partial<Equipment>): Doc => ({
  ...doc,
  equipment: { ...doc.equipment, [id]: { ...(doc.equipment[id] as Equipment), ...patch } },
});

describe("el archivo de reglas", () => {
  const file = JSON.parse(
    readFileSync(new URL("../rules/cocina.json", import.meta.url), "utf8"),
  ) as { rules: Record<string, Record<string, unknown>> };
  const edited = (id: string, patch: Record<string, unknown>) =>
    readRules({ rules: { ...file.rules, [id]: { ...file.rules[id], ...patch } } });

  it("está bien escrito y trae todas las reglas", () => {
    expect(RULE_PROBLEMS).toEqual([]);
    expect(Object.keys(file.rules).sort()).toEqual([...RULE_IDS].sort());
  });
  it("una norma dice dónde se leyó; lo demás dice que falta confirmarlo", () => {
    for (const { source } of Object.values(KITCHEN_RULES)) {
      if (source.kind === "norm") expect(source.url).toMatch(/(bcn|leychile)\.cl/);
      else expect(source.text).toContain("a confirmar por el arquitecto");
    }
  });
  it.each([
    ["centímetros con texto", "aisle", { value_mm: "90" }],
    ["un cero de más", "aisle", { value_mm: 9000 }],
    ["cero", "aisle", { value_mm: 0 }],
    ["un equipo que no existe", "hot_wet", { kinds: ["cocina"] }],
    ["sin contra qué", "hot_wet", { against: [] }],
    ["sin fuente", "aisle", { source: { kind: "reference", text: "" } }],
    ["una norma sin dónde leerla", "aisle", { source: { kind: "norm", text: "NCh 1" } }],
    [
      "un enlace que no es web",
      "aisle",
      { source: { kind: "reference", text: "x", url: "javascript:1" } },
    ],
    ["medida donde no va", "hood_missing", { value_mm: 10 }],
  ] as const)("no usa una regla mal escrita: %s", (_, id, patch) => {
    const { rules, problems } = edited(id, patch);
    expect(rules[id]).toBeUndefined();
    expect(problems).toHaveLength(1);
    expect(Object.keys(rules)).toHaveLength(RULE_IDS.length - 1);
  });
  it("un archivo roto no bota nada: queda sin reglas y lo dice", () => {
    for (const broken of [null, [], {}, { rules: 3 }]) {
      expect(readRules(broken).problems).toHaveLength(RULE_IDS.length);
      expect(reviewNorms(fixture("casino-isla"), readRules(broken).rules)).toEqual([]);
    }
  });
  it("se puede apagar una regla y cambiar su valor", () => {
    const doc = fixture("casino-isla");
    expect(edited("hood_cover", { enabled: false }).problems).toEqual([]);
    const off = reviewNorms(doc, edited("hood_cover", { enabled: false }).rules);
    expect(off.some(({ rule }) => rule === "hood_cover")).toBe(false);
    const wide = reviewNorms(doc, edited("hood_overhang", { value_mm: 80 }).rules);
    expect(wide.some(({ rule }) => rule === "hood_overhang")).toBe(false);
  });
});

describe("el casino con isla", () => {
  const casino = fixture("casino-isla");

  it("la campana deja 30 cm de la primera cocina afuera, por la izquierda", () => {
    expect(only(casino, "hood_cover")).toEqual([
      { rule: "hood_cover", ids: ["e5", "e1"], mm: 300, side: "left", at: { x: 1850, y: 2300 } },
    ]);
  });
  it("y por la derecha sobresale solo 10 cm de la freidora", () => {
    expect(only(casino, "hood_overhang")).toMatchObject([
      { ids: ["e5", "e4"], mm: 100, side: "right" },
    ]);
  });
  it("centrada y de 3,90 m, la campana queda bien", () => {
    const wide = change(casino, "e5", {
      position: pt(3500, 2300),
      footprint: { w: 3900, d: 1200 },
    });
    expect(only(wide, "hood_cover", "hood_overhang")).toEqual([]);
  });
  it("lo demás que encuentra", () => {
    expect(reviewNorms(casino).map(({ rule, ids }) => [rule, ids])).toEqual([
      ["hood_missing", ["e11"]],
      ["hood_cover", ["e5", "e1"]],
      ["hood_overhang", ["e5", "e4"]],
      ["aisle", ["e1", "e11"]],
      ["between_machines", ["e1", "e7"]],
    ]);
  });
  it("el paso más angosto es entre dos máquinas: también lo dice la norma", () => {
    expect(only(casino, "aisle")).toMatchObject([{ ids: ["e1", "e11"], machines: true }]);
  });
  it("no cambia el plano y siempre dice lo mismo", () => {
    const before = JSON.stringify(casino);
    expect(reviewNorms(casino)).toEqual(reviewNorms(casino));
    expect(JSON.stringify(casino)).toBe(before);
  });
});

describe("campanas", () => {
  const cover = (doc: Doc) =>
    only(doc, "hood_cover", "hood_short", "hood_overhang", "hood_missing");

  it.each([0.2, 89.9999999])("dos campanas unidas, una girada %s°, cubren como una", (rotation) => {
    // Lejos del origen: ahí una diferencia chica de giro separaba las cajas medio metro.
    const size: [number, number] = rotation > 45 ? [1200, 1000] : [1000, 1200];
    const doc = build([
      place("e1", "cocina", [10000, 8000], [1200, 800]),
      hood("h1", [9500, 8000], [1000, 1200]),
      hood("h2", [10500, 8000], size, { rotation }),
    ]);
    expect(only(doc, "hood_cover", "hood_short", "hood_missing")).toEqual([]);
  });
  it("dos campanas unidas cubren como una", () => {
    const doc = build([
      place("e1", "cocina 6 platos", [1000, 1000], [1200, 800]),
      hood("h1", [500, 1000], [1000, 1200]),
      hood("h2", [1500, 1000], [1000, 1200]),
    ]);
    expect(cover(doc)).toEqual([]);
  });
  it("separadas, no", () => {
    const doc = build([
      place("e1", "cocina 6 platos", [1000, 1000], [1200, 800]),
      hood("h1", [450, 1000], [1000, 1200]),
      hood("h2", [1600, 1000], [1000, 1200]),
    ]);
    expect(cover(doc).some(({ rule }) => rule === "hood_cover")).toBe(true);
  });
  it("traslapadas o de distinto fondo también cubren como una", () => {
    const range = place("e1", "cocina 6 platos", [900, 1000], [1200, 800]);
    const over = (second: [number, number], depth: number) =>
      cover(
        build([range, hood("h1", [500, 1000], [1000, 1200]), hood("h2", second, [1000, depth])]),
      );
    expect(over([1300, 1000], 1200)).toEqual([]);
    // La segunda es menos honda: falta saliente adelante y atrás, no "60 cm por la derecha".
    expect(over([1500, 1000], 1000).map(({ rule, mm, side }) => [rule, mm, side])).toEqual([
      ["hood_overhang", 100, "top"],
      ["hood_overhang", 100, "bottom"],
    ]);
    expect(over([1500, 1000], 700)).toMatchObject([
      { rule: "hood_short", mm: 50, side: "top", ids: ["h1", "e1"] },
      { rule: "hood_short", mm: 50, side: "bottom", ids: ["h1", "e1"] },
    ]);
  });
  it.each([
    ["cocina", 0, "hood_cover"],
    ["cocina", 90, "hood_short"],
    ["cocina inducción", 0, "hood_short"],
    ["horno combi", 0, "hood_short"],
  ] as const)(
    "es norma solo en el ancho de lo que es a gas: %s a %i grados",
    (label, turn, rule) => {
      const doc = build([
        place("e1", label, [0, 0], [800, 800], { rotation: turn }),
        hood("h1", [400, 0], [1200, 1200]),
      ]);
      expect(only(doc, "hood_cover", "hood_short")).toMatchObject([
        { rule, mm: 200, side: "left" },
      ]);
    },
  );
  it("contra un muro puede llegar a ras", () => {
    const ops = [
      place("e1", "cocina", [1000, 450], [800, 800]),
      hood("h1", [1000, 550], [1200, 1000]),
    ];
    expect(cover(build(ops))).toMatchObject([{ rule: "hood_overhang", mm: 0, side: "top" }]);
    expect(cover(build([wall("w1", [0, 0], [3000, 0]), ...ops]))).toEqual([]);
  });
  it.each([
    [90, "top"],
    [180, "right"],
    [270, "bottom"],
    [45, "left"],
  ] as const)("girada %i grados dice el lado del dibujo", (rotation, side) => {
    const turn = (x: number): [number, number] => {
      const rad = (rotation * Math.PI) / 180;
      return [2000 + x * Math.cos(rad), 2000 + x * Math.sin(rad)];
    };
    const doc = build([
      place("e1", "cocina", turn(0), [1000, 800], { rotation }),
      hood("h1", turn(400), [1400, 1200], { rotation }),
    ]);
    const [issue] = only(doc, "hood_cover");
    expect(issue?.mm).toBeCloseTo(200, 6);
    // A 45 grados el lado cae justo entre dos: vale cualquiera de ellos.
    expect(rotation === 45 ? ["left", "top"] : [side]).toContain(issue?.side);
  });
  it("junta en un aviso los equipos sin campana, y no cuenta lo que se demuele", () => {
    const doc = build([
      place("e1", "cocina", [0, 0]),
      place("e2", "freidora", [2000, 0]),
      place("e3", "plancha", [4000, 0], [800, 800], { state: "demolish" }),
      place("e4", "mesón", [6000, 0]),
    ]);
    expect(only(doc, "hood_missing")).toMatchObject([{ ids: ["e1", "e2"] }]);
  });
  it("un extractor de jugos no es una campana", () => {
    const doc = build([place("e1", "cocina", [0, 0]), place("e2", "extractor de jugos", [0, 0])]);
    expect(only(doc, "hood_missing")).toHaveLength(1);
  });

  const hung = (base: number | undefined, label = "cocina") =>
    build([
      place("e1", label, [0, 0], [800, 800], { height: 900 }),
      hood("h1", [0, 0], [1200, 1200], { base_z: base }),
    ]);
  const levels = (doc: Doc) =>
    only(doc, "hood_floor", "hood_near", "hood_far").map(({ rule, mm }) => [rule, mm]);
  it("alturas: justo en el límite está bien", () => {
    expect(levels(hung(2000))).toEqual([]);
    expect(levels(hung(2100))).toEqual([]);
    expect(levels(hung(1900))).toEqual([["hood_floor", 1900]]);
    expect(levels(hung(2200))).toEqual([["hood_far", 1300]]);
    expect(levels(hung(1400))).toEqual([
      ["hood_floor", 1400],
      ["hood_near", 500],
    ]);
    expect(levels(hung(1400, "cocina eléctrica"))).toEqual([["hood_floor", 1400]]);
  });
  it("sin altura no inventa una: la pide", () => {
    expect(levels(hung(undefined))).toEqual([]);
    expect(hoodsWithoutHeight(hung(undefined))).toEqual(["h1"]);
    expect(hoodsWithoutHeight(hung(2000))).toEqual([]);
  });
});

describe("distancias", () => {
  const two = (first: string, second: string, gap: number, extra: Op[] = []) =>
    build([
      place("e1", first, [0, 0], [800, 800]),
      place("e2", second, [800 + gap, 0], [800, 800]),
      ...extra,
    ]);

  it.each([
    ["hot_wet", "cocina", "lavafondos", 200, 300],
    ["hot_cold", "horno combi", "refrigerador", 0, 300],
    ["fryer_flame", "freidora", "cocina", 300, 410],
  ] as const)("%s avisa bajo el mínimo y calla en el límite", (rule, a, b, close, enough) => {
    expect(only(two(a, b, close), rule)).toMatchObject([{ ids: ["e1", "e2"], mm: close }]);
    expect(only(two(a, b, enough), rule)).toEqual([]);
  });
  it("un muro entre los dos los separa", () => {
    const between = wall("w1", [500, -2000], [500, 2000]);
    expect(only(two("cocina", "refrigerador", 200), "hot_cold")).toHaveLength(1);
    expect(only(two("cocina", "refrigerador", 200, [between]), "hot_cold")).toEqual([]);
  });
  it("una encimera de inducción no tiene llama", () => {
    expect(only(two("freidora", "encimera inducción", 100), "fryer_flame")).toEqual([]);
  });
  it("el encendido eléctrico no la hace eléctrica", () => {
    for (const label of ["cocina 6 platos encendido eléctrico", "cocina a gas chispa eléctrica"]) {
      expect(only(two("freidora", label, 100), "fryer_flame")).toHaveLength(1);
    }
  });
  it("un muro corto entre los dos no los separa", () => {
    const doc = (half: number) =>
      build([
        place("e1", "cocina", [0, 0], [800, 1200]),
        place("e2", "refrigerador", [1000, 0], [800, 1200]),
        wall("w1", [500, -half], [500, half]),
      ]);
    expect(only(doc(100), "hot_cold")).toHaveLength(1);
    expect(only(doc(700), "hot_cold")).toEqual([]);
  });
  it("gas: junta los que están pegados al muro", () => {
    const doc = build([
      wall("w1", [-1000, 0], [6000, 0]),
      place("e1", "cocina", [0, 450]),
      place("e2", "freidora", [1500, 470]),
      place("e3", "plancha", [3000, 500]),
      place("e4", "plancha eléctrica", [4500, 450]),
    ]);
    expect(only(doc, "gas_wall")).toMatchObject([{ ids: ["e1", "e2"], mm: 0 }]);
  });
});

describe("pasillos y frentes", () => {
  it("una fila contra otra es un pasillo, y se dice lo más angosto", () => {
    const doc = build([
      place("a1", "mesón", [400, 0], [800, 700]),
      place("a2", "mesón", [1200, 25], [800, 750]),
      place("b1", "estantería", [400, 1500], [800, 700]),
      place("b2", "estantería", [1200, 1500], [800, 700]),
    ]);
    const found = only(doc, "aisle");
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ mm: 750 });
    expect([...(found[0]?.ids ?? [])].sort()).toEqual(["a1", "a2", "b1", "b2"]);
    expect(found[0]?.ids[0]).toBe("a2");
  });
  it("los dos lados de una isla son dos pasillos", () => {
    const doc = build([
      place("a1", "mesón", [0, 0], [2000, 700]),
      place("b1", "mesón", [0, 1500], [2000, 700]),
      place("c1", "mesón", [0, 3050], [2000, 700]),
    ]);
    expect(only(doc, "aisle").map(({ mm }) => mm)).toEqual([800, 850]);
  });
  it.each([
    [899, 0],
    [900, 0],
    [890, 1],
    [500, 1],
    [499, 0],
  ])("de %i mm: %i avisos", (gap, count) => {
    const doc = build([
      place("a1", "mesón", [0, 0], [2000, 700]),
      place("b1", "mesón", [0, 700 + gap], [2000, 700]),
    ]);
    expect(only(doc, "aisle")).toHaveLength(count);
  });
  it("un lavaplatos dentro del mesón no repite el pasillo, y una campana no lo angosta", () => {
    const doc = build([
      place("a1", "mesón", [0, 0], [2000, 700]),
      place("a2", "lavaplatos", [0, 0], [500, 600]),
      place("b1", "mesón", [0, 1550], [2000, 700]),
      hood("h1", [0, 700], [2000, 400]),
    ]);
    expect(only(doc, "aisle")).toMatchObject([{ ids: ["a1", "b1"], mm: 850 }]);
  });
  it("un pilar en medio no esconde el pasillo: es lo más angosto", () => {
    const doc = build([
      place("a1", "mesón", [0, 0], [2000, 700]),
      place("b1", "mesón", [0, 1500], [2000, 700]),
      {
        op: "element.add",
        id: "p1",
        type: "column",
        path: [pt(0, 750)],
        section: { kind: "rect", w: 300, d: 300 },
        base_z: 0,
      },
    ]);
    expect(only(doc, "aisle")).toMatchObject([{ mm: 250 }]);
    expect(only(doc, "aisle")[0]?.ids).toContain("p1");
  });
  it("un lavavajillas bajo el mesón también es una máquina", () => {
    const doc = build([
      place("a1", "mesón", [0, 0], [2000, 700]),
      place("a2", "lavavajillas", [0, 0], [600, 600]),
      place("b1", "batidora", [0, 1650], [800, 700]),
    ]);
    expect(only(doc, "between_machines")).toMatchObject([{ ids: ["a2", "b1"], mm: 1000 }]);
    const together = build([
      place("a1", "mesón", [0, 0], [3000, 700]),
      place("a2", "lavavajillas", [-1000, 0], [600, 600]),
      place("a3", "refrigerador", [1000, 0], [600, 600]),
    ]);
    expect(only(together, "between_machines")).toEqual([]);
  });
  it("entre máquinas: un solo aviso, y solo si se enfrentan", () => {
    const doc = build([
      place("e1", "lavavajillas", [0, 0]),
      place("e2", "batidora", [0, 2000]),
      place("e3", "batidora", [1000, 2000]),
      place("e4", "mesón", [-2000, 0]),
    ]);
    expect(only(doc, "between_machines")).toMatchObject([{ ids: ["e1", "e2"], mm: 1200 }]);
  });
  it.each([0, 90, 180, 270, 30])("frente a un horno girado %i grados", (rotation) => {
    const rad = (rotation * Math.PI) / 180;
    const ahead = (y: number): [number, number] => [-Math.sin(rad) * y, Math.cos(rad) * y];
    const doc = (y: number) =>
      build([
        place("e1", "horno convector", [0, 0], [800, 800], { rotation }),
        place("e2", "mesón", ahead(y), [1000, 600], { rotation }),
      ]);
    const [issue] = only(doc(1300), "oven_front");
    expect(issue?.ids).toEqual(["e1", "e2"]);
    expect(issue?.mm).toBeCloseTo(600, 6);
    expect(only(doc(1300), "aisle")).toEqual([]);
    expect(only(doc(1700), "oven_front")).toEqual([]);
    // Detrás y a los lados no molesta.
    expect(only(doc(-800), "oven_front")).toEqual([]);
  });
  it("con el frente contra el muro, dice que parece al revés", () => {
    const doc = build([
      wall("w1", [-2000, 0], [2000, 0]),
      place("e1", "refrigerador", [0, -450], [700, 800]),
    ]);
    expect(only(doc, "fridge_front")).toMatchObject([{ ids: ["e1", "w1"], backwards: true }]);
  });
});
