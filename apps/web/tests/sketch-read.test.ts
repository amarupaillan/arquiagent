import { AiError, type ObjectRequest } from "@arquiagent/ai-adapter";
import { apply, type Doc, emptyDoc } from "@arquiagent/plan-core";
import { readPlan } from "@arquiagent/plan-contract";
import ell from "@arquiagent/plan-contract/fixtures/cocina-en-l.json" with { type: "json" };
import { describe, expect, it } from "vitest";

import { changesPlan, readSketch, type SketchAi, SketchError } from "../lib/sketch/read";
import type { SketchReply } from "../lib/sketch/reply";

/** Pieza de 5,20 x 3,80 por dentro, muros de 150. `right` es el eje del muro derecho. */
const room = (right = 5275): SketchReply["ops"] =>
  [
    ["w1", { x: -75, y: -75 }, { x: right, y: -75 }],
    ["w2", { x: right, y: -75 }, { x: right, y: 3875 }],
    ["w3", { x: -75, y: 3875 }, { x: right, y: 3875 }],
    ["w4", { x: -75, y: -75 }, { x: -75, y: 3875 }],
  ].map(([id, a, b]) => ({
    op: "wall.add",
    id,
    a,
    b,
    thickness: 150,
    kind: "existing",
  })) as SketchReply["ops"];

const reply = (over: Partial<SketchReply> = {}): SketchReply => ({
  understood: "Es una pieza de 5,20 por 3,80.",
  ops: room(),
  measurements: [width()],
  assumptions: [],
  questions: [],
  lessons: [],
  ...over,
});

const width = (over: Partial<SketchReply["measurements"][number]> = {}) => ({
  text: "5,20",
  mm: 5200,
  what: "ancho de la pieza",
  sure: true,
  fits: true,
  target: { kind: "room_side" as const, wall_id: "w1" },
  ...over,
});

/** IA de mentira: responde en orden y guarda lo que le pidieron. */
function fakeAi(...answers: (unknown | Error)[]) {
  const requests: ObjectRequest[] = [];
  const ai: SketchAi = {
    async generateObject(request) {
      requests.push(request);
      const answer = answers[requests.length - 1];
      if (answer instanceof Error) throw answer;
      if (answer === undefined) throw new Error("la prueba no esperaba otra llamada");
      return { output: answer, model: "modelo-de-prueba" };
    },
  };
  return { ai, requests };
}

const read = (ai: SketchAi, doc: Doc | null = null, said = "es una cocina") =>
  readSketch({ doc, said, lessons: [], history: [] }, { ai, model: "modelo" });

const planWith = (ops: SketchReply["ops"]): Doc => {
  const result = apply(emptyDoc(), ops);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

describe("leer un croquis", () => {
  it("acepta a la primera una respuesta que cierra", async () => {
    const { ai, requests } = fakeAi(reply());
    const result = await read(ai);
    expect(requests).toHaveLength(1);
    expect(result.repairs).toBe(0);
    expect(Object.keys(result.doc.walls)).toEqual(["w1", "w2", "w3", "w4"]);
    expect(result.measurements[0]?.check).toEqual({ status: "ok", actual: 5200 });
    expect(result.warnings).toEqual([]);
    expect(changesPlan(null, result)).toBe(true);
  });

  it("devuelve la medida que no cierra y se queda con la corrección", async () => {
    const { ai, requests } = fakeAi(reply({ ops: room(5075) }), reply());
    const result = await read(ai);
    expect(result.repairs).toBe(1);
    expect(requests[1]?.prompt).toContain("debe dar 5200 mm y en tu plano da 5000 mm");
    expect(result.measurements[0]?.check.status).toBe("ok");
    expect(result.warnings).toEqual([]);
  });

  it("si la segunda vuelta no mejora, avisa en vez de callar", async () => {
    const { ai } = fakeAi(reply({ ops: room(5075) }), reply({ ops: room(5075) }));
    const result = await read(ai);
    expect(result.warnings).toEqual([
      "La medida «5,20» (ancho de la pieza) no calza: en el plano da 5,00 m.",
    ]);
  });

  it("una segunda vuelta que falla no bota la primera respuesta", async () => {
    const { ai } = fakeAi(reply({ ops: room(5075) }), new AiError("UPSTREAM", "se cortó"));
    const result = await read(ai);
    expect(Object.keys(result.doc.walls)).toHaveLength(4);
    expect(result.warnings).toHaveLength(1);
  });

  it("avisa los números dudosos y los que no se pueden leer", async () => {
    const { ai, requests } = fakeAi(
      reply({
        measurements: [
          width({ sure: false }),
          width({ text: "?", mm: null, what: "el ancho de la puerta" }),
        ],
      }),
    );
    const result = await read(ai);
    expect(requests).toHaveLength(1);
    expect(result.warnings).toEqual([
      "Revise «5,20» (ancho de la pieza): la letra me dejó dudas.",
      "No pude leer un número: el ancho de la puerta.",
    ]);
  });

  it("un número que el croquis contradice no gasta otra vuelta: queda avisado", async () => {
    const { ai, requests } = fakeAi(
      reply({
        measurements: [width({ text: "5,40", mm: 5400, fits: false })],
        questions: [{ text: "¿El ancho es 5,20 o 5,40?", options: ["5,20", "5,40"] }],
      }),
    );
    const result = await read(ai);
    expect(requests).toHaveLength(1);
    expect(result.warnings[0]).toContain("«5,40»");
    expect(result.questions).toHaveLength(1);
  });

  it("pide de nuevo si el formato viene malo y se rinde con un mensaje claro", async () => {
    const good = fakeAi({ cualquier: "cosa" }, reply());
    expect((await read(good.ai)).repairs).toBe(1);

    const bad = fakeAi({ cualquier: "cosa" }, { otra: "cosa" });
    await expect(read(bad.ai)).rejects.toMatchObject({ code: "UNREADABLE" });
  });

  it("no aplica operaciones que el plano rechaza", async () => {
    const orphan = { op: "opening.set", id: "p9", patch: { offset: 100 } } as never;
    const { ai, requests } = fakeAi(reply({ ops: [orphan] }), reply());
    const result = await read(ai);
    expect(requests[1]?.prompt).toContain("Operación 0");
    expect(Object.keys(result.doc.walls)).toHaveLength(4);
  });

  it("una campana sobre la cocina no gasta otra vuelta de IA", async () => {
    const place = (id: string, label: string, y: number) =>
      ({
        op: "equipment.place",
        id,
        label,
        position: { x: 1000, y },
        rotation: 0,
        footprint: { w: 900, d: 800 },
      }) as never;
    const { ai, requests } = fakeAi(
      reply({ ops: [...room(), place("e1", "Cocina", 400), place("e2", "Campana", 400)] }),
    );
    const result = await read(ai);
    expect(requests).toHaveLength(1);
    expect(result.warnings).toEqual([]);
  });
});

describe("nada queda mal callado", () => {
  const place = (id: string, label: string, x: number, y: number) =>
    ({
      op: "equipment.place",
      id,
      label,
      position: { x, y },
      rotation: 0,
      footprint: { w: 1400, d: 800 },
    }) as never;
  const twice = (answer: SketchReply) => fakeAi(answer, answer);

  it("si falta un muro, la medida no se puede comprobar: lo corrige o lo avisa", async () => {
    const open = reply({ ops: room().slice(0, 3) });
    const fixed = fakeAi(open, reply());
    expect((await read(fixed.ai)).warnings).toEqual([]);
    expect(fixed.requests[1]?.prompt).toContain("no se puede comprobar");

    const result = await read(twice(open).ai);
    expect(result.warnings).toContain("No pude comprobar en el plano: «5,20» (ancho de la pieza).");
  });

  it("una altura no se mide en planta: se avisa en una línea, sin gastar otra vuelta", async () => {
    const other = { kind: "other" as const };
    const { ai, requests } = fakeAi(
      reply({
        measurements: [
          width(),
          width({ text: "2,40", mm: 2400, what: "altura del cielo", target: other }),
          width({ text: "90", mm: 900, what: "alto del mesón", target: other }),
        ],
      }),
    );
    const result = await read(ai);
    expect(requests).toHaveLength(1);
    expect(result.warnings).toEqual([
      "No pude comprobar en el plano: «2,40» (altura del cielo), «90» (alto del mesón).",
    ]);
  });

  it("un choque que la segunda vuelta no arregla se dice con su nombre", async () => {
    const inWall = await read(
      twice(reply({ ops: [...room(), place("e1", "Mesón", 2000, 150)] })).ai,
    );
    expect(inWall.warnings).toEqual(["«Mesón» queda metido en un muro."]);

    const overlap = await read(
      twice(
        reply({
          ops: [...room(), place("e1", "Mesón", 2000, 400), place("e2", "Cocina", 2700, 400)],
        }),
      ).ai,
    );
    expect(overlap.warnings).toEqual(["«Mesón» y «Cocina» quedan uno encima del otro."]);
  });

  it("un choque que ya estaba aceptado no se repite en cada corrección", async () => {
    const before = planWith([...room(), place("e1", "Mesón", 2000, 150)]);
    const note = { op: "note.add", id: "n1", position: { x: 900, y: 2000 }, text: "Cocina" };
    const { ai, requests } = fakeAi(reply({ ops: [note as never], measurements: [] }));
    expect((await read(ai, before, "esto es la cocina")).warnings).toEqual([]);
    expect(requests).toHaveLength(1);
  });

  it("si la corrección mueve lo que chocaba y sigue chocando, lo corrige o lo dice", async () => {
    const before = planWith([...room(), place("e1", "Mesón", 2000, 150)]);
    const moveTo = (y: number) =>
      reply({
        ops: [{ op: "equipment.move", id: "e1", position: { x: 2000, y } } as never],
        measurements: [],
      });

    const fixed = fakeAi(moveTo(250), moveTo(400));
    expect((await read(fixed.ai, before, "saca el mesón del muro")).warnings).toEqual([]);
    expect(fixed.requests[1]?.prompt).toContain('El equipo "e1" choca con el muro "w1".');

    const still = await read(twice(moveTo(250)).ai, before, "saca el mesón del muro");
    expect(still.warnings).toEqual(["«Mesón» queda metido en un muro."]);
  });

  it("cambiarle el nombre a lo que chocaba no es tocar el choque", async () => {
    const before = planWith([
      ...room(),
      place("e1", "Mesón", 2000, 150),
      place("e2", "Cocina", 2700, 150),
    ]);
    // Así cambia la IA un nombre: saca el equipo y pone otro, con otro id, en el mismo lugar.
    const rename = [
      { op: "equipment.remove", id: "e1" } as never,
      place("e3", "Mesón de acero", 2000, 150),
    ];
    const { ai, requests } = fakeAi(reply({ ops: rename, measurements: [] }));
    expect((await read(ai, before, "el mesón es de acero")).warnings).toEqual([]);
    expect(requests).toHaveLength(1);
  });

  it("si la esquina que le pidieron cerrar sigue abierta, lo dice", async () => {
    const before = planWith(room(5075).map((op, i) => (i === 1 ? room()[1]! : op)));
    const closer = { op: "wall.set", id: "w1", patch: { b: { x: 5175, y: -75 } } } as never;
    const answer = reply({ ops: [closer], measurements: [] });
    const result = await read(twice(answer).ai, before, "cierra la esquina de arriba");
    expect(result.warnings).toEqual(["Hay una esquina que no quedó bien cerrada."]);
  });

  it("una cota mala se dice otra vez si cambia lo que mide", async () => {
    const wrong = {
      op: "dim.add",
      id: "d1",
      from: { kind: "wall_end", wall_id: "w1", end: "a" },
      to: { kind: "wall_end", wall_id: "w1", end: "b" },
      value_override: 6000,
    } as never;
    const before = planWith([...room(), wrong]);
    const grow = { op: "wall.move", id: "w2", delta: { x: 500, y: 0 } } as never;
    const answer = reply({ ops: [grow], measurements: [] });
    const result = await read(twice(answer).ai, before, "agranda la pieza 50 cm a la derecha");
    expect(result.warnings).toEqual(["Hay una cota que dice 6,00 m y en el plano mide 5,85 m."]);
  });

  it("dice qué equipo tapa la puerta", async () => {
    const door = {
      op: "opening.add",
      id: "p1",
      wall_id: "w1",
      offset: 1675,
      width: 900,
      type: "door",
    } as never;
    const { ai } = fakeAi(reply({ ops: [...room(), door, place("e1", "Mesón", 2000, 400)] }));
    expect((await read(ai)).warnings).toEqual(["«Mesón» tapa una puerta."]);
  });

  it("una cota con un número inventado encima no pasa callada", async () => {
    const fake = {
      op: "dim.add",
      id: "d1",
      from: { kind: "wall_end", wall_id: "w1", end: "a" },
      to: { kind: "wall_end", wall_id: "w1", end: "b" },
      value_override: 6000,
    } as never;
    const { ai, requests } = twice(reply({ ops: [...room(), fake] }));
    const result = await read(ai);
    expect(requests).toHaveLength(2);
    expect(result.warnings).toEqual(["Hay una cota que dice 6,00 m y en el plano mide 5,35 m."]);
  });
});

describe("lo que el croquis dice a medias", () => {
  const pillar = (x: number) =>
    ({
      op: "element.add",
      id: "k1",
      type: "column",
      path: [{ x, y: 1700 }],
      section: { kind: "rect", w: 400, d: 400 },
      base_z: 0,
    }) as never;
  const toPillar = width({
    text: "2,80",
    mm: 2800,
    what: "del muro izquierdo al pilar",
    target: { kind: "equipment_from_wall", equipment_id: "k1", wall_id: "w4" } as never,
  });

  it("comprueba dónde queda un pilar y lo hace corregir", async () => {
    const at = (x: number) =>
      reply({ ops: [...room(), pillar(x)], measurements: [width(), toPillar] });
    const { ai, requests } = fakeAi(at(2800), at(3000));
    const result = await read(ai);
    expect(requests[1]?.prompt).toContain("debe dar 2800 mm y en tu plano da 2600 mm");
    expect(result.warnings).toEqual([]);
    expect(requests[0]?.system).toContain("equipo, pilar, ducto o cenefa");
  });

  it("un número tachado no se avisa como dudoso, pero se dice que no se usó", async () => {
    const old = width({ text: "5,60", mm: 5600, what: "ancho, tachado", crossed: true } as never);
    const { ai, requests } = fakeAi(reply({ measurements: [width(), old] }));
    const result = await read(ai);
    expect(requests).toHaveLength(1);
    expect(result.measurements.map((item) => item.text)).toEqual(["5,20"]);
    expect(result.warnings).toEqual([]);
    expect(result.assumptions).toEqual(["No usé «5,60»: está tachado."]);
  });

  it("no repite lo tachado si la IA ya lo dijo", async () => {
    const old = width({ text: "5,60", mm: 5600, what: "ancho", crossed: true } as never);
    const said = "Usé 5,20 porque el 5,60 está tachado.";
    const { ai } = fakeAi(reply({ measurements: [width(), old], assumptions: [said] }));
    expect((await read(ai)).assumptions).toEqual([said]);
  });

  it("un número que no calza y que nadie preguntó queda avisado", async () => {
    const loose = width({ fits: false });
    const quiet = await read(fakeAi(reply({ measurements: [loose] })).ai);
    expect(quiet.warnings).toEqual([
      "La medida «5,20» (ancho de la pieza) no calza con las demás: revise cuál vale.",
    ]);
    const questions = [{ text: "¿El ancho es 5,20 o 5,40?", options: [] }];
    const asked = await read(fakeAi(reply({ measurements: [loose], questions })).ai);
    expect(asked.warnings).toEqual([]);
  });

  it("dos números que no miden nada del plano: falta algo y manda a mirar de nuevo", async () => {
    const other = { kind: "other" as const };
    const chain = [
      width({ text: "1,00", mm: 1000, what: "primer tramo a la izquierda", target: other }),
      width({ text: "1,60", mm: 1600, what: "segundo tramo a la izquierda", target: other }),
    ];
    const { ai, requests } = fakeAi(reply({ measurements: [width(), ...chain] }), reply());
    expect((await read(ai)).warnings).toEqual([]);
    expect(requests[1]?.prompt).toContain('"1,00" (primer tramo a la izquierda), "1,60"');

    const one = fakeAi(reply({ measurements: [width(), chain[0]!] }));
    await read(one.ai);
    expect(one.requests).toHaveLength(1);
  });

  it("si una suma no cierra por un 1 que parece 7, lo dice para leerlo de nuevo", async () => {
    // Arriba dice 2,10 + 3,10 = 5,20 y se leyó 2,70: el resto da 60 cm menos.
    const window = {
      op: "opening.add",
      id: "v1",
      wall_id: "w1",
      offset: 2775,
      width: 1000,
      type: "window",
    } as never;
    const wrong = [
      width(),
      width({
        text: "2,70",
        mm: 2700,
        what: "hasta la ventana",
        target: { kind: "opening_from_wall", opening_id: "v1", wall_id: "w4" } as never,
      }),
      width({
        text: "2,10",
        mm: 2100,
        what: "de la ventana a la derecha",
        fits: false,
        target: { kind: "opening_from_wall", opening_id: "v1", wall_id: "w2" } as never,
      }),
    ];
    const answer = reply({ ops: [...room(), window], measurements: wrong });
    const { ai, requests } = fakeAi(answer, answer);
    const result = await read(ai);
    expect(requests[1]?.prompt).toContain("«2,70» fuera «2,10»");
    expect(result.warnings).toEqual([
      "La medida «2,10» (de la ventana a la derecha) no calza: en el plano da 1,50 m. Calzaría si «2,70» fuera «2,10» o «2,10» fuera «2,70».",
    ]);
  });

  it("si ninguna cifra parecida lo explica, no gasta otra vuelta", async () => {
    const odd = width({ text: "5,40", mm: 5400, fits: false });
    const { ai, requests } = fakeAi(reply({ measurements: [width(), odd] }));
    expect((await read(ai)).warnings).toEqual([
      "La medida «5,40» (ancho de la pieza) no calza: en el plano da 5,20 m.",
    ]);
    expect(requests).toHaveLength(1);
  });

  const door = (id: string, over: object = {}) =>
    ({
      op: "opening.add",
      id,
      wall_id: "w3",
      offset: id === "p1" ? 675 : 2675,
      width: 900,
      type: "door",
      ...over,
    }) as never;

  it("si no se ve hacia dónde abre una puerta, lo pregunta el código", async () => {
    const result = await read(fakeAi(reply({ ops: [...room(), door("p1")] })).ai);
    expect(result.questions).toEqual([
      {
        text: "¿Hacia dónde abre la puerta de 90 cm del muro de abajo?",
        options: [
          "Hacia arriba, bisagra a la izquierda",
          "Hacia arriba, bisagra a la derecha",
          "Hacia abajo, bisagra a la izquierda",
          "Hacia abajo, bisagra a la derecha",
        ],
      },
    ]);
  });

  it("no pregunta por la puerta si ya se sabe, si la IA preguntó o si venía así", async () => {
    const known = door("p1", { swing: "right", hinge: "start" });
    expect((await read(fakeAi(reply({ ops: [...room(), known] })).ai)).questions).toEqual([]);

    const questions = [{ text: "¿La puerta abre hacia adentro?", options: ["Sí", "No"] }];
    const asked = await read(fakeAi(reply({ ops: [...room(), door("p1")], questions })).ai);
    expect(asked.questions).toEqual(questions);

    const before = planWith([...room(), door("p1")]);
    const note = { op: "note.add", id: "n1", position: { x: 900, y: 900 }, text: "Bar" } as never;
    const later = fakeAi(reply({ ops: [note], measurements: [] }));
    expect((await read(later.ai, before, "es el bar")).questions).toEqual([]);
  });

  it("varias puertas sin sentido son una sola pregunta", async () => {
    const result = await read(
      fakeAi(reply({ ops: [...room(), door("p1"), door("p2", { wall_id: "w4", width: 800 })] })).ai,
    );
    expect(result.questions).toEqual([
      {
        text: "¿Hacia dónde abren estas puertas: la de 90 cm del muro de abajo y la de 80 cm del muro de la izquierda?",
        options: [],
      },
    ]);
  });
});

describe("corregir un plano", () => {
  it("compara lo que se corrió con el plano de antes", async () => {
    const before = planWith([
      ...room(),
      {
        op: "opening.add",
        id: "p1",
        wall_id: "w3",
        offset: 675,
        width: 900,
        type: "door",
      } as never,
    ]);
    const { ai, requests } = fakeAi(
      reply({
        ops: [{ op: "opening.set", id: "p1", patch: { offset: 1175 } } as never],
        measurements: [
          width({
            text: "50 cm",
            mm: 500,
            what: "lo que se corre",
            target: { kind: "moved", id: "p1" },
          }),
        ],
      }),
    );
    const result = await read(ai, before, "corre la puerta 50 cm a la derecha");
    expect(requests).toHaveLength(1);
    expect(requests[0]?.prompt).toContain("Plano actual:");
    expect(requests[0]?.prompt).toContain("«corre la puerta 50 cm a la derecha»");
    expect(result.doc.openings.p1?.offset).toBe(1175);
    // El plano de partida no se toca: es una revisión inmutable.
    expect(before.openings.p1?.offset).toBe(675);
  });

  it("le cuenta a la IA todo lo que hay dibujado, también pilares, recintos y cielos", async () => {
    const plan = readPlan(ell);
    if (!plan.ok) throw new Error(plan.detail);
    const { ai, requests } = fakeAi(reply({ ops: [], measurements: [] }));
    await read(ai, plan.plan, "pon un lavafondos al lado del pilar");
    const { walls, openings, equipment, soffits, elements, spaces, ceilings, notes } = plan.plan;
    const drawn = [walls, openings, equipment, soffits, elements, spaces, ceilings, notes];
    expect(Object.keys(elements).length * Object.keys(spaces).length).toBeGreaterThan(0);
    for (const id of drawn.flatMap((items) => Object.keys(items))) {
      expect(requests[0]?.prompt).toContain(`"id":"${id}"`);
    }
  });

  it("una respuesta que solo pregunta no cambia el plano", async () => {
    const before = planWith(room());
    const { ai } = fakeAi(
      reply({
        ops: [],
        measurements: [],
        questions: [{ text: "¿Cuál puerta?", options: ["La de arriba", "La de abajo"] }],
      }),
    );
    expect(changesPlan(before, await read(ai, before, "mueve la puerta"))).toBe(false);
  });
});

describe("cuando la IA no responde", () => {
  it.each([
    [new AiError("USAGE_LIMIT", "límite"), "AI_LIMIT"],
    [new AiError("NOT_CONFIGURED", "falta la CLI"), "AI_UNAVAILABLE"],
    [new AiError("UPSTREAM", "superó el tiempo máximo"), "AI_TIMEOUT"],
    [new Error("cualquier otra cosa"), "AI_UNAVAILABLE"],
  ])("traduce %s a un aviso entendible", async (failure, code) => {
    const { ai } = fakeAi(failure);
    const error = await read(ai).then(
      () => null,
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(SketchError);
    expect((error as SketchError).code).toBe(code);
  });
});
