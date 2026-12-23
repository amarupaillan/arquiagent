import {
  type MeasuredV2,
  measuresOf,
  type RecognisedRoom,
  type ScanGeometry,
} from "@arquiagent/scan-contract";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type Scale, solveScale, toSurveyResult, updateScale } from "../src/index.ts";
import { expectCode, kitchen, MM_PER_UNIT, reference, wall6 } from "./kitchen.ts";

function scaleOf(...references: Parameters<typeof solveScale>[0][number][]): Scale {
  const state = solveScale(references);
  if (state.status !== "ok") throw new Error(state.status);
  return state.scale;
}
const mms = (list: (MeasuredV2 | null)[]) => list.map((one) => Math.round(one?.mm ?? NaN));
const exact = scaleOf(reference("r1", 2400));

describe("AC-B8 to millimetres", () => {
  const result = toSurveyResult(kitchen(), exact);

  it("finds the kitchen again", () => {
    expect(result.puntos.map((point) => point.map(Math.round))).toEqual([
      [0, 0],
      [0, 4000],
      [3000, 4000],
      [3000, 2500],
      [5000, 2500],
      [5000, 0],
    ]);
    expect(mms(result.muros)).toEqual([4000, 3000, 1500, 2000, 2500, 5000]);
    expect(mms([result.altura])).toEqual([2700]);
    expect(
      result.vanos.map((v) => [v.muro, v.tipo, ...mms([v.desde, v.ancho, v.alto, v.antepecho])]),
    ).toEqual([
      [5, "puerta", 3700, 900, 2050, 0],
      [4, "ventana", 700, 1200, 1000, 1050],
    ]);
    expect(
      result.equipos.map((e) => [
        e.id,
        Math.round(e.x),
        Math.round(e.y),
        e.giro,
        ...mms([e.ancho, e.fondo, e.alto, e.base]),
        e.confirmado,
      ]),
    ).toEqual([
      ["b1", 400, 2000, 90, 900, 800, 1700, 0, false],
      ["b2", 2600, 350, 180, 2400, 700, 900, 0, false],
      ["b3", 1500, 3550, 0, 1200, 900, 900, 0, false],
      ["b4", 1500, 3500, 0, 1600, 1000, 500, 2000, false],
    ]);
  });

  it("every size is an estimate, with its error and its reference", () => {
    const all = measuresOf(result);
    expect(all).toHaveLength(6 + 1 + 2 * 4 + 4 * 4);
    for (const one of all) {
      expect(one.con).toBeUndefined();
      expect(one.estimada?.referencia).toBe("r1");
    }
    expect(result.escala).toEqual({
      provisional: false,
      referencias: [
        { id: "r1", tipo: "known", nombre: "la medida r1", mm: 2400, error_mm: 5 * Math.SQRT1_2 },
      ],
    });
  });

  it("adds the error of the scale and the one of the position", () => {
    const rel = 5 / 2400;
    // Two corners with 5 mm each; ceiling and box with 10; opening with 7.5 and one corner.
    expect(result.muros[5]?.estimada?.error_mm).toBeCloseTo(Math.hypot(5000 * rel, 5, 5), 6);
    expect(result.altura?.estimada?.error_mm).toBeCloseTo(Math.hypot(2700 * rel, 10), 6);
    expect(result.equipos[0]?.ancho.estimada?.error_mm).toBeCloseTo(Math.hypot(900 * rel, 10), 6);
    expect(result.vanos[0]?.ancho.estimada?.error_mm).toBeCloseTo(Math.hypot(900 * rel, 7.5), 6);
    expect(result.vanos[0]?.desde.estimada?.error_mm).toBeCloseTo(
      Math.hypot(3700 * rel, 7.5, 5),
      6,
    );
  });

  it("names the reference that weighs the most", () => {
    const two = toSurveyResult(kitchen(), scaleOf(reference("s", 900), reference("l", 2400)));
    expect(two.muros[0]?.estimada?.referencia).toBe("l");
    expect(two.escala.referencias.map(({ id }) => id)).toEqual(["l", "s"]);
  });

  it("a provisional scale has no reference, and says so", () => {
    const door = reference("door", 2000, { kind: "typical" });
    const { escala, muros } = toSurveyResult(kitchen(), scaleOf(door));
    expect(escala.provisional).toBe(true);
    expect(escala.referencias.map(({ tipo }) => tipo)).toEqual(["typical"]);
    expect(muros[0]?.estimada?.referencia).toBeNull();
  });

  it("no camera is exact, and no box goes under the floor", () => {
    const geometry = kitchen();
    Object.assign(geometry.boxes[0]!, { sigma: 0 });
    geometry.boxes[0]!.center.z = -0.002;
    const { base } = toSurveyResult(geometry, exact).equipos[0]!;
    expect(base).toEqual({ mm: 0, estimada: { error_mm: 1, referencia: "r1" } });
  });

  it("a ceiling nobody saw stays unknown", () => {
    expect(toSurveyResult({ ...kitchen(), ceiling: null }, exact).altura).toBeNull();
  });

  it("an opening nobody recognised is a window or a pass by its lower edge", () => {
    const geometry = kitchen();
    geometry.openings.forEach((one) => Object.assign(one, { hint: "unknown" }));
    expect(toSurveyResult(geometry, exact).vanos.map(({ tipo }) => tipo)).toEqual([
      "paso",
      "ventana",
    ]);
    geometry.openings.forEach((one) => Object.assign(one, { hint: "pass" }));
    expect(toSurveyResult(geometry, exact).vanos.map(({ tipo }) => tipo)).toEqual(["paso", "paso"]);
  });

  it("keeps the warnings of the scan, and counts the ones that do not fit", () => {
    const warn = (n: number): ScanGeometry["warnings"] =>
      Array.from({ length: n }, (_, i) => ({ code: "WALL_WEAK", ids: [], message: `aviso ${i}` }));
    const avisos = (n: number) => toSurveyResult({ ...kitchen(), warnings: warn(n) }, exact).avisos;
    expect(avisos(1)).toEqual(["aviso 0"]);
    expect(avisos(50)).toHaveLength(50);
    expect(avisos(50)[49]).toBe("aviso 49");
    expect(avisos(60)).toHaveLength(50);
    expect(avisos(60)[49]).toBe("Hay 11 avisos más del escaneo.");
  });

  it("takes a version of the history as it is", () => {
    const { history } = updateScale([], [reference("r1", 2400)], "2026-12-22T12:00:00Z");
    expect(toSurveyResult(kitchen(), history[0]!)).toEqual(result);
  });

  it("AC-B10 refuses a broken scan, a broken scale and an impossible size", () => {
    const broken = kitchen();
    broken.corners[0]!.x = NaN;
    expectCode(() => toSurveyResult(broken, exact), "INVALID_GEOMETRY");
    expectCode(() => toSurveyResult(kitchen(), { ...exact, mm_per_unit: NaN }), "INVALID_SCALE");
    expectCode(() => toSurveyResult(kitchen(), { ...exact, provisional: true }), "INVALID_SCALE");
    expectCode(() => toSurveyResult(kitchen(), { ...exact, mm_per_unit: 1e6 }), "INVALID_RESULT");
  });
});

describe("AC-B4 another scale is a multiplication", () => {
  const factor = fc.double({ min: 0.1, max: 10, noNaN: true });
  const at = (k: number): Scale => ({ ...exact, mm_per_unit: MM_PER_UNIT * k });

  it("one scale and then another is the last one, and the scan does not change", () => {
    fc.assert(
      fc.property(factor, factor, (first, last) => {
        const geometry = kitchen();
        toSurveyResult(geometry, at(first));
        expect(toSurveyResult(geometry, at(last))).toEqual(toSurveyResult(kitchen(), at(last)));
        expect(geometry).toEqual(kitchen());
      }),
    );
  });

  it("keeps proportions and angles", () => {
    const angles = (points: [number, number][]) =>
      points.map(([x, y], i) => {
        const [nx, ny] = points[(i + 1) % points.length]!;
        return Math.atan2(ny - y, nx - x);
      });
    // A room with no right angles too: turned, and with one corner moved.
    const geometry = kitchen();
    geometry.corners[1]!.x -= 0.35;
    const base = toSurveyResult(geometry, at(1));
    fc.assert(
      fc.property(factor, (k) => {
        const other = toSurveyResult(geometry, at(k));
        const before = measuresOf(base);
        measuresOf(other).forEach(({ mm }, i) => expect(mm / k).toBeCloseTo(before[i]!.mm, 6));
        const was = angles(base.puntos);
        angles(other.puntos).forEach((angle, i) => expect(angle).toBeCloseTo(was[i]!, 9));
        expect(other.equipos.map(({ giro }) => giro)).toEqual(base.equipos.map((e) => e.giro));
      }),
    );
  });
});

describe("AC-B9 a verified measure", () => {
  const walls = (...references: Parameters<typeof solveScale>[0][number][]) =>
    toSurveyResult(kitchen(), scaleOf(...references)).muros;

  it("is kept in its wall as it was read, and the others stay estimated", () => {
    const muros = walls(wall6({ real_mm: 5012 }));
    expect(muros[5]).toEqual({ mm: 5012, con: "laser" });
    muros.slice(0, 5).forEach((one) => {
      expect(one.con).toBeUndefined();
      expect(one.estimada?.referencia).toBe("w6");
    });
  });

  it("works with a tape, from either end and at any height", () => {
    const { a, b } = wall6();
    expect(walls(wall6({ kind: "tape", a: b, b: a }))[5]?.con).toBe("huincha");
    expect(walls(wall6({ a: { ...a, z: 0.8 }, b: { ...b, z: 0.8 } }))[5]?.con).toBe("laser");
  });

  it("takes the tool that was most precise, not the one that weighs the most", () => {
    const tape = wall6({
      id: "t",
      kind: "tape",
      real_mm: 5003,
      real_error_mm: 3,
      scan_error: 1e-6,
    });
    const laser = wall6({ real_error_mm: 1, scan_error: 0.01 });
    expect(scaleOf(tape, laser).references[0]?.id).toBe("t");
    expect(walls(tape, laser)[5]).toEqual({ mm: 5000, con: "laser" });
  });

  it("is not part of a wall whose corners are badly placed", () => {
    const geometry = kitchen();
    geometry.corners.forEach((corner) => Object.assign(corner, { sigma: 0.04 }));
    const part = wall6({ a: { x: 3.9, y: 0, z: 0 }, real_mm: 4875 });
    expect(toSurveyResult(geometry, scaleOf(part)).muros[5]?.con).toBeUndefined();
    expect(toSurveyResult(geometry, scaleOf(wall6())).muros[5]?.con).toBe("laser");
  });

  it.each([
    ["part of the wall", { a: { x: 3.9, y: 0, z: 0 }, real_mm: 4875 }],
    ["nearly the whole wall", { a: { x: 3.999, y: 0, z: 0 } }],
    ["almost level", { a: { x: 4, y: 0, z: 0.001 } }],
    ["something the person already knew", { kind: "known" as const }],
    ["another thing that is as long as the wall", { target: "b2" }],
    ["a measure nobody tied to a wall", { target: undefined }],
    ["a slope from floor to ceiling", { a: { x: 4, y: 0, z: 2 }, real_mm: 5590 }],
  ])("is not %s", (_name, over) => {
    walls(wall6(over)).forEach((one) => expect(one.con).toBeUndefined());
  });
});

describe("with what the model recognised", () => {
  /** Half of the real size: everything has to come out doubled. */
  const HALF = MM_PER_UNIT / 2;
  const guess = (mm: number) => ({ mm: mm / 2, estimada: { error_mm: 10, referencia: null } });
  const vano = { desde: guess(1), ancho: guess(1), alto: guess(1), antepecho: { mm: 0 } };
  const seen = (): RecognisedRoom => ({
    version: 1,
    mm_per_unit: HALF,
    vanos: [
      { ...vano, muro: 5, tipo: "paso", bisagra: "derecha" },
      { ...vano, muro: 4, tipo: "ventana", bisagra: "izquierda" },
    ],
    equipos: [
      {
        id: "e1",
        nombre: "horno combinado",
        x: 200,
        y: 1000,
        giro: 90,
        ancho: guess(900),
        fondo: guess(800),
        alto: guess(1700),
        base: guess(0),
        confirmado: false,
      },
    ],
    instalaciones: [
      { id: "i1", tipo: "gas", x: 750, y: 2000, altura: guess(600), muro: 1, confirmado: false },
      { id: "i2", tipo: "desague", x: 1000, y: 100, altura: { mm: 0 }, confirmado: false },
    ],
    names: { b1: "el horno" },
    avisos: ["Falta decir qué es el bulto b2."],
  });

  it("takes its names and brings its guessed sizes to the real scale", () => {
    const result = toSurveyResult(kitchen(), exact, seen());
    const [oven] = result.equipos;
    expect(result.equipos).toHaveLength(1);
    expect([oven?.nombre, Math.round(oven?.x ?? 0), Math.round(oven?.y ?? 0)]).toEqual([
      "horno combinado",
      400,
      2000,
    ]);
    expect(mms([oven?.ancho ?? null, oven?.fondo ?? null, oven?.alto ?? null])).toEqual([
      900, 800, 1700,
    ]);
    // The 10 mm of the guess are 20 real ones, and the scale adds its own.
    expect(oven?.alto.estimada?.error_mm).toBeCloseTo(Math.hypot(20, 1700 * exact.rel_error), 6);
    expect(oven?.alto.estimada?.referencia).toBe("r1");
    expect(result.instalaciones.map((i) => [i.tipo, i.muro, Math.round(i.altura.mm)])).toEqual([
      ["gas", 1, 600],
      ["desague", undefined, 0],
    ]);
    expect(result.avisos).toEqual(["Falta decir qué es el bulto b2."]);
  });

  it("the openings take the kind and the hinge, and keep the size of the scan", () => {
    const { vanos } = toSurveyResult(kitchen(), exact, seen());
    expect(vanos.map((v) => [v.tipo, v.bisagra, Math.round(v.ancho.mm)])).toEqual([
      ["paso", "derecha", 900],
      ["ventana", "izquierda", 1200],
    ]);
  });

  it("whatever the guess was, the result is the same", () => {
    const other = seen();
    const double = ({ mm }: MeasuredV2) => ({ mm: mm * 2, ...guessError });
    const guessError = { estimada: { error_mm: 20, referencia: null } };
    const oven = other.equipos[0]!;
    Object.assign(other, {
      mm_per_unit: MM_PER_UNIT,
      equipos: [
        {
          ...oven,
          x: 400,
          y: 2000,
          ancho: double(oven.ancho),
          fondo: double(oven.fondo),
          alto: double(oven.alto),
          base: double(oven.base),
        },
      ],
      instalaciones: [],
    });
    const [a] = toSurveyResult(kitchen(), exact, seen()).equipos;
    const [b] = toSurveyResult(kitchen(), exact, other).equipos;
    expect(a?.alto.mm).toBeCloseTo(b?.alto.mm ?? 0, 6);
    expect(a?.alto.estimada?.error_mm).toBeCloseTo(b?.alto.estimada?.error_mm ?? 0, 6);
    expect(a?.x).toBeCloseTo(b?.x ?? 0, 6);
  });

  it("refuses what came from another scan", () => {
    expectCode(
      () => toSurveyResult(kitchen(), exact, { ...seen(), vanos: [] }),
      "INVALID_RECOGNISED",
    );
  });
});
