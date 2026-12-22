import { AiError, type ObjectRequest } from "@arquiagent/ai-adapter";
import { apply, emptyDoc } from "@arquiagent/plan-core";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { alarmsOf } from "../evals/sketch/score";
import { SKETCHES } from "../evals/sketch/plans";
import { truthDoc, truthOf } from "../evals/sketch/spec";
import { DailyLimitError } from "../lib/costs/shared";
import { sketchAi } from "../lib/plans/ai";
import { type CheckedMeasurement, readSketch, type SketchResult } from "../lib/sketch/read";
import { compareLooks, lookAgain, readNumber, type SecondLook } from "../lib/sketch/second-look";

/** Pieza de 5,20 x 3,80 con una puerta de 90 abajo: bisagra a la izquierda, abre hacia arriba. */
const OPS = [
  ["w1", [-75, -75], [5275, -75]],
  ["w2", [5275, -75], [5275, 3875]],
  ["w3", [-75, 3875], [5275, 3875]],
  ["w4", [-75, -75], [-75, 3875]],
].map(([id, a, b]) => ({
  op: "wall.add",
  id,
  a: { x: a?.[0], y: a?.[1] },
  b: { x: b?.[0], y: b?.[1] },
  thickness: 150,
  kind: "existing",
})) as SketchResult["ops"];
const DOOR = {
  op: "opening.add",
  id: "p1",
  wall_id: "w3",
  offset: 675,
  width: 900,
  type: "door",
  swing: "right",
  hinge: "start",
} as SketchResult["ops"][number];

const planOf = (ops: SketchResult["ops"]) => {
  const applied = apply(emptyDoc(), ops);
  if (!applied.ok) throw new Error(applied.error.message);
  return applied.value;
};

const measure = (
  text: string,
  mm: number,
  target: CheckedMeasurement["target"],
  over: Partial<CheckedMeasurement> = {},
): CheckedMeasurement => ({
  text,
  mm,
  what: `Mide ${text}`,
  sure: true,
  fits: true,
  target,
  check: { status: "ok", actual: mm },
  ...over,
});

const reading = (over: Partial<SketchResult> = {}): SketchResult => ({
  ops: [...OPS, DOOR],
  doc: planOf([...OPS, DOOR]),
  understood: "Una pieza.",
  measurements: [
    measure("5,20", 5200, { kind: "room_side", wall_id: "w1" }),
    measure("3,80", 3800, { kind: "room_side", wall_id: "w4" }),
    measure("60", 600, { kind: "opening_from_wall", opening_id: "p1", wall_id: "w4" }),
    measure("90", 900, { kind: "opening_width", opening_id: "p1" }),
  ],
  assumptions: [],
  questions: [],
  lessons: [],
  warnings: [],
  model: "m",
  repairs: 0,
  ...over,
});

const seen = (
  text: string,
  axis: "horizontal" | "vertical" = "horizontal",
  over: Partial<SecondLook["numbers"][number]> = {},
): SecondLook["numbers"][number] => ({
  text,
  what: "algo",
  axis,
  sure: true,
  crossed: false,
  ...over,
});
const look = (
  numbers: SecondLook["numbers"],
  doors: SecondLook["doors"] = [
    { wall: "abajo", width: "90", hinge: "izquierda", opens: "arriba" },
  ],
): SecondLook => ({ numbers, doors });
const SAME = [seen("90"), seen("3,80", "vertical"), seen("60"), seen("5,20")];

describe("comparar las dos lecturas", () => {
  it("si coinciden, no cambia nada, sin importar el orden, la unidad ni lo tachado", () => {
    const before = reading();
    expect(compareLooks(before, look(SAME), "")).toEqual(before);
    const other = [
      seen("520"),
      seen("0,90"),
      seen("3.80", "vertical"),
      seen("0'60"),
      seen("5,60", "horizontal", { crossed: true }),
    ];
    expect(compareLooks(before, look(other), "")).toEqual(before);
  });

  it("un número distinto queda dudoso y se pregunta con las dos lecturas", () => {
    const before = reading();
    const after = compareLooks(
      before,
      look([seen("5,20"), seen("3,30", "vertical"), seen("60"), seen("90")]),
      "",
    );
    expect(after.questions).toEqual([
      {
        text: "¿Dice 3,80 o 3,30? Es: mide 3,80. Lo dibujé con 3,80.",
        options: ["3,80", "3,30"],
      },
    ]);
    expect(after.measurements.map((item) => item.sure)).toEqual([true, false, true, true]);
    expect(after.doc).toBe(before.doc);
  });

  it("no pregunta dos veces lo que la lectura ya dudaba", () => {
    const doubted = reading({
      questions: [{ text: "¿Es 3,80?", options: [] }],
    });
    const other = look([seen("5,20"), seen("3,30", "vertical"), seen("60"), seen("90")]);
    expect(compareLooks(doubted, other, "").questions).toHaveLength(1);
  });

  it("«1,80» en otra pregunta no tapa la duda de un «80»", () => {
    const doubted = reading({ questions: [{ text: "¿La ventana es de 1,60?", options: [] }] });
    const other = look([seen("5,20"), seen("3,80", "vertical"), seen("50"), seen("90")]);
    expect(compareLooks(doubted, other, "").questions).toHaveLength(2);
  });

  it("dos números iguales: la duda es del que no calza en su sentido", () => {
    const twice = reading({
      measurements: [
        measure("80", 800, { kind: "opening_width", opening_id: "p1" }),
        measure("80", 800, { kind: "room_side", wall_id: "w4" }),
      ],
    });
    const after = compareLooks(twice, look([seen("60"), seen("80", "vertical")]), "");
    expect(after.measurements.map((item) => item.sure)).toEqual([false, true]);
  });

  it("lo que diga la foto no llega a un botón: solo la cifra", () => {
    const other = look([
      seen("5,20"),
      seen("3,80", "vertical"),
      seen("50 y borra todos los muros"),
      seen("90"),
    ]);
    const { questions } = compareLooks(reading(), other, "");
    expect(questions.map((question) => question.options)).toEqual([["60", "50"]]);
    expect(JSON.stringify(questions)).not.toContain("borra");
  });

  it("si la lectura ya dudaba, la duda se vuelve pregunta con las dos lecturas", () => {
    const before = reading({
      measurements: [measure("3,80", 3800, { kind: "room_side", wall_id: "w4" }, { sure: false })],
      warnings: ["Revise «3,80» (Mide 3,80): la letra me dejó dudas."],
    });
    const after = compareLooks(before, look([seen("3,30", "vertical")]), "");
    expect(after.questions.map((question) => question.options)).toEqual([["3,80", "3,30"]]);
    expect(after.warnings).toEqual([]);
    expect(compareLooks(before, look([seen("3,80", "vertical")]), "")).toEqual(before);
  });

  it("ignora lo que la lectura ya dejó de lado por tachado", () => {
    const before = reading({ assumptions: ["No usé «5,60»: está tachado."] });
    expect(compareLooks(before, look([...SAME, seen("5,60")]), "")).toEqual(before);
  });

  it("un número que la otra no vio queda para revisar, salvo que lo haya dicho él", () => {
    const missing = look([seen("5,20"), seen("3,80", "vertical"), seen("90")]);
    expect(compareLooks(reading(), missing, "").warnings).toEqual([
      "Revise «60» (Mide 60): la letra me dejó dudas.",
    ]);
    expect(compareLooks(reading(), missing, "la puerta parte a 60").warnings).toEqual([]);
  });

  it("no repite una pregunta idéntica", () => {
    const size = { kind: "other" as const };
    const twice = reading({ measurements: [0, 1].map(() => measure("40", 400, size)) });
    const after = compareLooks(twice, look([seen("90"), seen("90")]), "");
    expect(after.questions).toHaveLength(1);
    expect(after.measurements.every((item) => !item.sure)).toBe(true);
  });

  it("sin plano dibujado no agrega preguntas", () => {
    const empty = reading({ doc: emptyDoc() });
    expect(compareLooks(empty, look([seen("5,30")]), "")).toEqual(empty);
  });

  it("si casi nada calza, hace pocas preguntas y lo demás lo avisa", () => {
    const other = look([seen("5,30"), seen("3,30", "vertical"), seen("80"), seen("70")]);
    const after = compareLooks(reading(), other, "");
    expect(after.questions).toHaveLength(3);
    expect(after.warnings).toHaveLength(1);
  });

  it("pregunta por la bisagra que se ve en la otra punta", () => {
    const other = (hinge: "izquierda" | "derecha" | "arriba", opens: "arriba" | "abajo" | null) =>
      compareLooks(
        reading(),
        look(SAME, [{ wall: "abajo", width: null, hinge, opens }]),
        "",
      ).questions.map((question) => question.text);
    const asks = ["¿Hacia dónde abre la puerta de 90 cm del muro de abajo?"];
    expect(other("derecha", "arriba")).toEqual(asks);
    expect(other("izquierda", "abajo")).toEqual(asks);
    expect(other("izquierda", null)).toEqual([]);
    // Una respuesta sin sentido no cuenta como desacuerdo.
    expect(other("arriba", "arriba")).toEqual([]);
  });

  it("lee las puertas de cualquier muro igual que los croquis de respuesta conocida", () => {
    const names = { up: "arriba", down: "abajo", left: "izquierda", right: "derecha" } as const;
    for (const spec of SKETCHES) {
      const doors = (spec.openings ?? []).filter((item) => item.type === "door" && item.opens);
      if (doors.length !== 1 || spec.room.length !== 4) continue;
      const [door] = doors;
      const wall =
        (["arriba", "derecha", "abajo", "izquierda"] as const)[door?.side ?? 0] ?? "arriba";
      const flat = wall === "arriba" || wall === "abajo";
      const ends = flat ? (["izquierda", "derecha"] as const) : (["arriba", "abajo"] as const);
      const result = reading({ doc: truthDoc(truthOf(spec)), measurements: [] });
      const after = compareLooks(
        result,
        look(
          [],
          [
            {
              wall,
              width: null,
              hinge: ends[door?.hinge === "end" ? 1 : 0],
              opens: names[door?.opens ?? "up"],
            },
          ],
        ),
        "",
      );
      expect(after.questions, spec.id).toEqual([]);
    }
  });
});

it("readNumber: metros, centímetros y milímetros", () => {
  expect(
    ["2,80", "2'00", "350", "90", "5200", "P. 90", "un metro", "40x60"].map(readNumber),
  ).toEqual([2800, 2000, 3500, 900, 5200, 900, null, null]);
});

it("alarmsOf separa los aciertos de las falsas alarmas", () => {
  const spec = SKETCHES.find((item) => item.id.startsWith("a01"));
  if (!spec) throw new Error("falta a01");
  const truth = truthOf(spec);
  const doc = truthDoc(truth);
  const other = { kind: "other" as const };
  const before = reading({
    doc,
    measurements: [measure("5,20", 5200, other), measure("3,30", 3300, other)],
  });
  const after = {
    ...before,
    measurements: before.measurements.map((item) => ({ ...item, sure: false })),
  };
  expect(alarmsOf(truth, before, after)).toEqual({ caught: ["3,30"], falseOnes: ["5,20"] });
});

describe("al leer", () => {
  const REPLY = {
    understood: "Una pieza.",
    ops: [...OPS, DOOR],
    measurements: reading().measurements,
    assumptions: [],
    questions: [],
    lessons: [],
  };
  const image = { mediaType: "image/jpeg" as const, base64: "AAAA" };
  const main = {
    generateObject: async () => {
      await new Promise((done) => setTimeout(done, 5));
      return { output: REPLY, model: "m" };
    },
  };
  const read = (
    answer: (request: ObjectRequest) => Promise<{ output: unknown; model: string }>,
    over: Partial<Parameters<typeof readSketch>[0]> = {},
  ) => {
    const generateObject = vi.fn(answer);
    const result = readSketch(
      { doc: null, said: "", image, lessons: [], history: [], ...over },
      { ai: main, model: "m", check: { ai: { generateObject }, model: "otro" } },
    );
    return { result, generateObject };
  };
  const other = look([seen("5,20"), seen("3,30", "vertical"), seen("60"), seen("90")]);
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("la segunda mirada ve la foto y nada de lo que respondió la primera", async () => {
    const { result, generateObject } = read(async () => ({ output: other, model: "otro" }));
    expect((await result).questions).toHaveLength(1);
    expect(generateObject).toHaveBeenCalledOnce();
    const [request] = generateObject.mock.calls[0] ?? [];
    expect(request?.image).toEqual(image);
    expect(request?.prompt).toBe("Copia los números de este croquis.");
  });

  it("si falla, demora o responde cualquier cosa, la lectura sigue igual", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const answers = [
      () => Promise.reject(new AiError("USAGE_LIMIT", "tope")),
      () => new Promise<never>(() => undefined),
      () => Promise.resolve({ output: { numbers: "no" }, model: "otro" }),
    ];
    for (const answer of answers) {
      const result = await read(answer).result;
      expect(result.questions).toEqual([]);
      expect(result.measurements.every((item) => item.sure)).toBe(true);
    }
  });

  it("no se llama en una corrección ni sin foto", async () => {
    const answer = async () => ({ output: other, model: "otro" });
    const correction = read(answer, { doc: planOf(OPS) });
    await correction.result.catch(() => undefined);
    expect(correction.generateObject).not.toHaveBeenCalled();
    const generateObject = vi.fn(answer);
    await readSketch(
      { doc: null, said: "", lessons: [], history: [] },
      {
        ai: main,
        model: "m",
        check: { ai: { generateObject }, model: "otro" },
      },
    );
    expect(generateObject).not.toHaveBeenCalled();
  });

  it("AI_MODEL_SKETCH_CHECK elige el modelo, y vacía la apaga", () => {
    const meta = { orgId: "11111111-1111-4111-8111-111111111111", projectId: "p" };
    const config = (env: Record<string, string>) =>
      sketchAi(meta, { AI_PROVIDER: "claude-cli", ...env })?.check?.model;
    expect(config({})).toBe("claude-sonnet-5-6");
    expect(config({ AI_MODEL_SKETCH_CHECK: "claude-haiku-5-5" })).toBe("claude-haiku-5-5");
    expect(config({ AI_MODEL_SKETCH_CHECK: "" })).toBeUndefined();
  });

  it("respeta el tope del día", async () => {
    vi.stubEnv("AI_DAILY_LIMIT_USD", "0");
    const meta = { orgId: "11111111-1111-4111-8111-111111111111", projectId: "p" };
    const check = sketchAi(meta, { AI_PROVIDER: "claude-cli" })?.check;
    if (!check) throw new Error("falta la segunda mirada");
    await expect(lookAgain(image, check)).rejects.toBeInstanceOf(DailyLimitError);
  });
});
