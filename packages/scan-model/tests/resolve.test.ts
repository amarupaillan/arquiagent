import { describe, expect, it } from "vitest";
import { Answer, EMPTY_ANSWER } from "../src/answer.ts";
import { merge, resolve, UNNAMED } from "../src/resolve.ts";
import { hitWall, project, rayOf } from "../src/room.ts";
import { toSurvey } from "../src/survey.ts";
import { equipo, GOOD, room, SCALE } from "./helpers.ts";

const messages = (answer: Answer, r = room()) => resolve(answer, r).faults.map((f) => f.message);
const first = (answer: Answer, r = room()) => resolve(answer, r).equipment[0];

describe("the code measures (AC-C1)", () => {
  it("has no place for a size or a position in the answer", () => {
    for (const extra of [
      { ...GOOD, muros: [{ id: "m1", largo: 9000 }] },
      { ...GOOD, equipos: [{ ...equipo(["b1"], "horno", "x"), ancho: 5000 }] },
      { ...GOOD, vanos: [{ id: "v1", tipo: "puerta", bisagra: "derecha", ancho: 3000 }] },
      { ...GOOD, instalaciones: [{ ...GOOD.instalaciones[0], x: 1 }] },
    ]) {
      expect(Answer.safeParse(extra).success).toBe(false);
    }
    expect(Answer.safeParse(GOOD).success).toBe(true);
  });

  it("takes sizes from the scan", () => {
    const { equipment, faults } = resolve(GOOD, room());
    expect(faults).toEqual([]);
    expect(equipment.map(({ box }) => [box.width, box.depth, box.height].map(Math.round))).toEqual([
      [900, 800, 1700],
      [2400, 700, 900],
      [1200, 900, 900],
      [1600, 1000, 500],
    ]);
  });

  it.each([
    ["opening", { vanos: [...GOOD.vanos, { id: "v9", tipo: "paso", bisagra: "derecha" }] }],
    ["box", { equipos: [...GOOD.equipos, equipo(["b9"], "horno", "otro")] }],
    ["box to cut", { partir: [{ bulto: "b9", lado: "ancho", cortes: [0.5] }] }],
    ["wall", { instalaciones: [{ ...GOOD.instalaciones[0], en: "m9" }] }],
    ["photo", { instalaciones: [{ ...GOOD.instalaciones[0], foto: "f9" }] }],
    ["photo that was not looked at", { instalaciones: [{ ...GOOD.instalaciones[0], foto: "f3" }] }],
    ["object's own name", { equipos: [...GOOD.equipos, equipo(["constructor"], "horno", "x")] }],
  ])("refuses an %s that does not exist", (_, change) => {
    const resolved = resolve(Answer.parse({ ...GOOD, ...change }), room());
    expect(resolved.faults).toHaveLength(1);
    expect(resolved.faults[0]?.message).toMatch(/existe/);
    expect(resolved.equipment).toHaveLength(4);
    expect(resolved.openings).toHaveLength(2);
  });
});

describe("boxes (AC-C2)", () => {
  it("a box that nobody named comes out as a plain volume, and it is said", () => {
    const { equipment, openings, faults } = resolve(EMPTY_ANSWER, room());
    expect(equipment.map((e) => [e.bultos[0], e.plantilla, e.nombre])).toEqual(
      ["b1", "b2", "b3", "b4"].map((id) => [id, "generico", UNNAMED]),
    );
    expect(openings.map((o) => o.tipo)).toEqual(["puerta", "ventana"]);
    expect(faults).toHaveLength(6);
  });

  it("does not use a box twice", () => {
    const twice = { ...GOOD, equipos: [...GOOD.equipos, equipo(["b1"], "refrigerador", "otro")] };
    expect(messages(twice)).toEqual(["«otro» usa un bulto que ya está en otra pieza."]);
    expect(messages({ ...GOOD, equipos: [equipo(["b1", "b1"], "horno", "x")] })[0]).toMatch(
      /ya está/,
    );
  });

  it("cuts a box by its width from left to right seen from its front, leaving nothing out", () => {
    const answer: Answer = {
      ...EMPTY_ANSWER,
      partir: [{ bulto: "b2", lado: "ancho", cortes: [0.25] }],
      equipos: [equipo(["b2/1"], "lavafondos", "a"), equipo(["b2/2"], "meson", "b")],
    };
    const [a, b] = resolve(answer, room()).equipment;
    // b2 is turned 180: its front looks to +y and its left, seen from there, is on +x.
    expect(a?.box.width).toBeCloseTo(600);
    expect(a?.box.center.x).toBeCloseTo(2600 + 900);
    expect(b?.box.width).toBeCloseTo(1800);
    expect(b?.box.center.x).toBeCloseTo(2600 - 300);
    // The cut was put by eye, and the size says so.
    expect(a?.box.error.width).toBeGreaterThan(200);
    expect(a?.box.error.depth).toBeCloseTo(10);
  });

  it("cuts a box by its height, from the bottom up", () => {
    const answer: Answer = {
      ...EMPTY_ANSWER,
      partir: [{ bulto: "b1", lado: "alto", cortes: [0.5] }],
      equipos: [equipo(["b1/2"], "horno", "arriba")],
    };
    const { equipment, faults } = resolve(answer, room());
    expect(equipment[0]?.box.center.z).toBeCloseTo(850);
    expect(equipment[0]?.box.height).toBeCloseTo(850);
    // The other half is still there.
    expect(equipment.some((e) => e.bultos[0] === "b1/1" && e.nombre === UNNAMED)).toBe(true);
    expect(faults.some((f) => f.message.includes("b1/1"))).toBe(true);
  });

  it.each([[[0]], [[1]], [[0.5, 0.5]], [[0.7, 0.3]], [[0.01]]])("refuses the cuts %j", (cortes) => {
    const answer: Answer = { ...GOOD, partir: [{ bulto: "b2", lado: "ancho", cortes }] };
    const { equipment, faults } = resolve(answer, room());
    expect(faults[0]?.message).toMatch(/cortes de b2/);
    expect(equipment).toHaveLength(4);
  });

  const beside = (gap: number, height = 0.72, angle = 180) =>
    room((g) => {
      g.boxes.push({
        ...(g.boxes[1] as (typeof g.boxes)[number]),
        id: "b5",
        center: { x: 2.08 - 0.96 - gap / 1250 - 0.2, y: 0.28, z: 0 },
        width: 0.4,
        height,
        angle,
      });
    });
  const both: Answer = {
    ...EMPTY_ANSWER,
    vanos: GOOD.vanos,
    equipos: [equipo(["b2", "b5"], "meson", "largo")],
  };

  it("joins two boxes side by side, whatever way each one looks", () => {
    for (const angle of [180, 0]) {
      const box = first(both, beside(0, 0.72, angle))?.box;
      expect(box?.width).toBeCloseTo(2900);
      expect(box?.depth).toBeCloseTo(700);
      expect(box?.center.x).toBeCloseTo(2600 - 250);
    }
  });

  it("does not join what leaves an empty space, beyond the slack", () => {
    expect(first(both, beside(190))?.nombre).toBe("largo");
    expect(messages(both, beside(210))[0]).toMatch(/no forman un solo volumen/);
    // A tall one next to a low one would fill the air over the low one.
    expect(messages(both, beside(0, 1.4))[0]).toMatch(/no forman/);
    expect(messages(both, beside(0, 0.72, 150))[0]).toMatch(/no forman/);
    expect(messages({ ...both, equipos: [equipo(["b1", "b2"], "meson", "x")] })[0]).toMatch(
      /no forman/,
    );
  });

  it("what was joined stays joined when the scale grows", () => {
    const k = 1.5;
    const answered = beside(190);
    const grown = { ...answered, boxes: answered.boxes.map((b) => bigger(b, k)) };
    expect(resolve(both, grown, k).equipment[0]?.nombre).toBe("largo");
    expect(resolve(both, grown).equipment[0]?.nombre).toBe(UNNAMED);
  });

  it("a special piece that is refused leaves its box as a volume, with its name", () => {
    const answer = { ...GOOD, equipos: [equipo(["b1"], "horno", "raro", 'load("/etc/passwd")')] };
    expect(first(answer)).toMatchObject({ nombre: "raro", plantilla: "generico", special: null });
    expect(messages(answer)).toContain(
      "La pieza especial de «raro»: trae algo que no se permite en la letra 6.",
    );
  });
});

type Box = ReturnType<typeof room>["boxes"][number];
const bigger = (b: Box, k: number): Box => ({
  ...b,
  center: { x: b.center.x * k, y: b.center.y * k, z: b.center.z * k },
  width: b.width * k,
  depth: b.depth * k,
  height: b.height * k,
});

describe("installations (AC-C3)", () => {
  it("a place in a photo is the place on the wall that the camera sees there", () => {
    const r = room();
    const photo = r.photos[0]!;
    const target = { x: 1000, y: 4000, z: 600 };
    const { u, v } = project(photo, target)!;
    const answer: Answer = {
      ...GOOD,
      instalaciones: [{ tipo: "gas", en: "m2", foto: "f1", u, v }],
    };
    const [mark] = resolve(answer, r).installations;
    expect(mark?.wall).toBe(1);
    expect(mark?.point.x).toBeCloseTo(1000);
    expect(mark?.point.y).toBeCloseTo(4000);
    expect(mark?.point.z).toBeCloseTo(600);
  });

  it("works on the floor", () => {
    const r = room();
    const { u, v } = project(r.photos[0]!, { x: 2000, y: 3000, z: 0 })!;
    const on = (en: string): Answer => ({
      ...GOOD,
      instalaciones: [{ tipo: "desague", en, foto: "f1", u, v }],
    });
    const [mark] = resolve(on("piso"), r).installations;
    expect(mark?.wall).toBeNull();
    expect(mark?.point.y).toBeCloseTo(3000);
    // The same place is not on the wall behind: under it there is floor.
    expect(resolve(on("m2"), r).installations).toEqual([]);
  });

  it.each([
    ["another wall", "m6", 0.5, 0.5],
    ["the floor, looking up", "piso", 0.5, 0.1],
    ["over the ceiling", "m2", 0.5, 0],
  ])("refuses a place that is not on %s", (_, en, u, v) => {
    // Closer, so that the top of the photo is over the ceiling.
    const r = room(
      (g) => void (g.photos[0]!.position = { x: 1.6, y: en === "m2" ? 0.1 : 0.64, z: 1.7 }),
    );
    const answer: Answer = {
      ...GOOD,
      instalaciones: [{ tipo: "agua_fria", en, foto: "f1", u, v }],
    };
    const { installations, faults } = resolve(answer, r);
    expect(installations).toEqual([]);
    expect(faults[0]?.message).toMatch(/no cae en/);
  });

  it("does not see through the corner of an L", () => {
    const r = room();
    // Looking at +x from the narrow part: m3 is in front of nothing, m5 is the last wall.
    const from = { x: 500, y: 3500, z: 1000 };
    expect(hitWall(r, from, { x: 1, y: 0, z: 0 })?.wall).toBe(2);
    expect(hitWall(r, { ...from, y: 1000 }, { x: 1, y: 0, z: 0 })?.wall).toBe(4);
  });

  it("the centre of the photo looks where the camera looks", () => {
    const ray = rayOf(room().photos[0]!, 0.5, 0.5);
    expect([ray.x, ray.y, ray.z].map((n) => Math.round(n * 1e6) / 1e6 + 0)).toEqual([0, 1, 0]);
  });
});

const KNOWN = new Set(["b1", "b2", "b3", "b4"]);

describe("corrections (AC-C6)", () => {
  it("change only what was wrong", () => {
    const bad: Answer = {
      ...GOOD,
      equipos: [...GOOD.equipos.slice(0, 3), equipo(["b4", "b9"], "campana", "mala")],
    };
    const { faults } = resolve(bad, room());
    const after: Answer = {
      vanos: [{ id: "v1", tipo: "ventana", bisagra: "izquierda" }],
      partir: [{ bulto: "b2", lado: "ancho", cortes: [0.5] }],
      equipos: [equipo(["b1"], "refrigerador", "cambiado"), equipo(["b4"], "campana", "buena")],
      instalaciones: [],
    };
    const merged = merge(bad, after, faults, KNOWN);
    expect(merged).toEqual({
      ...GOOD,
      equipos: [...GOOD.equipos.slice(0, 3), equipo(["b4"], "campana", "buena")],
    });
    expect(resolve(merged, room()).faults).toEqual([]);
  });

  it("an installation that was wrong goes away or comes back right, the others stay", () => {
    const good = GOOD.instalaciones[0]!;
    const bad: Answer = { ...GOOD, instalaciones: [{ ...good, en: "m9" }, good] };
    const { faults } = resolve(bad, room());
    expect(merge(bad, EMPTY_ANSWER, faults, KNOWN).instalaciones).toEqual([good]);
  });
});

describe("result (AC-C10)", () => {
  it("nothing is confirmed, no size says that somebody measured it", () => {
    const r = room();
    const part = toSurvey(r, resolve(GOOD, r), SCALE);
    expect(part.equipos).toHaveLength(4);
    expect(part.instalaciones).toHaveLength(1);
    for (const item of [...part.equipos, ...part.instalaciones])
      expect(item.confirmado).toBe(false);
    expect(JSON.stringify(part)).not.toContain('"con"');
    expect(part.equipos[0]).toMatchObject({ nombre: "horno convector", x: 400, y: 2000, giro: 90 });
    // 10 mm from the scan and 0.4 % of 2400 from the scale.
    expect(part.equipos[1]?.ancho).toEqual({
      mm: 2400,
      estimada: { error_mm: 13.9, referencia: "r1" },
    });
    expect(part.vanos[0]).toMatchObject({ muro: 5, tipo: "puerta", bisagra: "derecha" });
    expect(part.vanos[0]?.desde.mm).toBe(3700);
  });
});
