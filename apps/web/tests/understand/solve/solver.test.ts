import { AiError, type ObjectRequest } from "@arquiagent/ai-adapter";
import { emptyScene } from "@arquiagent/scene-core";
import { describe, expect, it } from "vitest";

import { DailyLimitError } from "../../../lib/costs/shared.ts";
import { planApplier, planResolver } from "../../../lib/understand/resolver.ts";
import {
  LIMIT_TEXT,
  type Rung,
  solve,
  type SolveInput,
} from "../../../lib/understand/solve/solver.ts";
import { closest } from "../../../lib/understand/solve/closest.ts";
import { kitchen, PLAN_VIEW, SCENE_VIEW } from "../fixture.ts";

const input = (said: string, more: Partial<SolveInput> = {}): SolveInput => ({
  said,
  doc: kitchen(),
  view: SCENE_VIEW,
  selected: [],
  mode: "maqueta",
  space: "r1",
  scene: emptyScene("p"),
  turns: [],
  lessons: [],
  ...more,
});
const reply = (over: object) => ({
  steps: [],
  question: null,
  differs: null,
  confidence: 0.95,
  ...over,
});
/** Un modelo de mentira por peldaño, que contesta en orden lo que se le da. */
function rungs(...scripts: Array<Array<object | Error>>) {
  const asked: ObjectRequest[] = [];
  const ladder = scripts.map((answers, at): Rung => ({
    model: `m${at}`,
    ai: {
      async generateObject(request) {
        asked.push(request);
        const next = answers.shift();
        if (!next) throw new Error("se le preguntó de más");
        if (next instanceof Error) throw next;
        return {
          output: next,
          model: `m${at}`,
          usage: { inputTokens: 4000, outputTokens: 100 },
          stopReason: null,
        };
      },
    },
  }));
  return { ladder, asked };
}
const run = (given: SolveInput, ladder: readonly Rung[] = []) =>
  solve(given, { ladder, resolve: planResolver, apply: planApplier });

const move = (mm: number, id = "e2") => ({
  kind: "plan",
  command: { verb: "move_by", id, direction: "right", mm },
});
const floor = (material: string) => ({ kind: "finish", target: "r1:floor", material });

describe("buscar cómo resolver", () => {
  it("combina varias órdenes que él dijo, y las hace juntas", async () => {
    const { ladder } = rungs([reply({ steps: [move(200), floor("porcelanato_gris_60x60")] })]);
    const got = await run(
      input("corre el mesón 20 a la derecha y piso de porcelanato gris"),
      ladder,
    );
    expect(got).toMatchObject({ kind: "do", by: "ai", differs: null });
    if (got.kind !== "do") throw new Error();
    expect(got.commands).toHaveLength(1);
    expect(got.ops).toEqual([
      { op: "finish.set", target: "r1:floor", finish: { material: "porcelanato_gris_60x60" } },
    ]);
  });

  it("si un paso no se puede, no hace ninguno: se lo devuelve a la IA y después ofrece", async () => {
    const half = reply({ steps: [move(200), floor("marmol_de_carrara")] });
    const { ladder, asked } = rungs([half], [half, half]);
    const got = await run(input("corre el mesón 20 a la derecha y piso de mármol"), ladder);
    expect(got.kind).toBe("ask");
    expect(got.by).toBe("rules");
    expect(asked).toHaveLength(3);
    expect(asked[2]?.prompt).toContain("marmol_de_carrara");
  });

  it("lo parecido se ofrece con la diferencia, y el botón dice lo que hace de verdad", async () => {
    const { ladder } = rungs([
      reply({ steps: [floor("pintura_gris_claro")], differs: "Pidió celeste y no hay." }),
    ]);
    const got = await run(input("piso celeste clarito"), ladder);
    expect(got).toMatchObject({
      kind: "ask",
      text: "Pidió celeste y no hay.",
      options: [{ label: expect.stringMatching(/^Pintura gris claro en el piso/) }],
    });
  });

  it("aunque la IA diga que es exacto, un material que él no nombró se pregunta", async () => {
    const { ladder } = rungs([reply({ steps: [floor("granito_negro")] })]);
    expect((await run(input("cambia esto por algo mejor"), ladder)).kind).toBe("ask");
  });

  it("nunca borra algo que él no pidió borrar", async () => {
    const gone = reply({ steps: [{ kind: "plan", command: { verb: "delete", id: "e2" } }] });
    const { ladder } = rungs([gone], [gone, gone]);
    const got = await run(input("no me gusta el mesón"), ladder);
    expect(got.by).toBe("rules");
    expect(JSON.stringify(got)).not.toContain('"delete"');
  });

  it("una opción que no se puede hacer se saca; las demás quedan", async () => {
    const { ladder } = rungs([
      reply({
        question: {
          text: "¿Qué cambio?",
          options: [
            floor("terrazo_blanco"),
            floor("no_existe"),
            { kind: "say", say: "agrega un mesón de 1,50" },
          ],
        },
      }),
    ]);
    const got = await run(input("cámbialo"), ladder);
    if (got.kind !== "ask") throw new Error();
    expect(got.options.map(({ label }) => label)).toEqual([
      "Terrazo blanco en el piso de «Cocina»",
      "agrega un mesón de 1,50",
    ]);
  });

  it("si el chico duda, pregunta al grande, que recibe el plano y lo conversado", async () => {
    const { ladder, asked } = rungs(
      [reply({ steps: [floor("terrazo_blanco")], confidence: 0.4 })],
      [reply({ question: { text: "¿Cuál?", options: [floor("terrazo_blanco")] } })],
    );
    const turns = [{ said: "piso gris", answer: "Porcelanato gris en el piso." }];
    const got = await run(input("mejor el otro", { turns }), ladder);
    expect(got).toMatchObject({ kind: "ask", by: "ai" });
    expect(asked.map(({ model }) => model)).toEqual(["m0", "m1"]);
    expect(asked[1]?.prompt).toContain("«Porcelanato gris en el piso.»");
    expect(got.spent).toHaveLength(2);
  });

  it("con el tope del día usado no insiste, lo dice y ofrece lo que se puede sin IA", async () => {
    const { ladder, asked } = rungs([new DailyLimitError()], []);
    const got = await run(input("que se vea más acogedor"), ladder);
    expect(asked).toHaveLength(1);
    expect(got).toMatchObject({ kind: "ask", limited: true, by: "rules" });
    if (got.kind !== "ask") throw new Error();
    expect(got.text).toContain(LIMIT_TEXT);
    expect(got.options.length).toBeGreaterThan(1);
  });

  it("si la IA se cae, igual hay algo que tocar", async () => {
    const down = new AiError("UPSTREAM", "caída");
    const { ladder } = rungs([down], [down]);
    const got = await run(input("y si le damos otra onda"), ladder);
    if (got.kind !== "ask") throw new Error();
    expect(got.limited).toBe(false);
    expect(got.options.length).toBeGreaterThan(1);
  });

  it("sin registro de costo no sigue gastando", async () => {
    const { ladder, asked } = rungs([new AiError("COST_LEDGER_FAILED", "disco")], []);
    await expect(run(input("otra onda"), ladder)).rejects.toThrow("disco");
    expect(asked).toHaveLength(1);
  });

  it("en el plano no pone terminaciones, que ahí no se ven", async () => {
    const wrong = reply({ steps: [floor("terrazo_blanco")] });
    const { ladder } = rungs([wrong], [wrong, wrong]);
    const got = await run(input("piso de terrazo", { mode: "plano", view: PLAN_VIEW }), ladder);
    expect(JSON.stringify(got)).not.toContain("finish.set");
  });

  it("las instrucciones no traen ninguna forma de aprobar, publicar o renderizar", async () => {
    const { ladder, asked } = rungs([
      reply({ question: { text: "¿?", options: [floor("roble")] } }),
    ]);
    await run(input("listo, mándalo"), ladder);
    expect(JSON.stringify(asked[0]?.schema)).not.toMatch(/render|approve|publish|send/);
  });
});

describe("lo más que cabe", () => {
  const doc = kitchen();
  it("si no cabe lo que pidió, ofrece cuánto sí y lo dice, sin IA", async () => {
    const limit: typeof planResolver = (_doc, command) =>
      command.verb === "move_by" && command.mm <= 350
        ? { kind: "ops", ops: [{ op: "equipment.remove", id: "e2" }], said: "" }
        : { kind: "error", message: "No cabe." };
    const command = { verb: "move_by", id: "e2", direction: "right", mm: 500 } as const;
    expect(closest(command, doc, PLAN_VIEW, limit)).toMatchObject({
      command: { mm: 350 },
      differs: "Pidió 50 cm; lo más que cabe es 35 cm.",
    });
    const { ladder, asked } = rungs([]);
    const got = await solve(input("córrela 50", { why: "No cabe.", tried: [command] }), {
      ladder,
      resolve: limit,
      apply: planApplier,
    });
    expect(asked).toEqual([]);
    expect(got).toMatchObject({
      kind: "ask",
      text: "No cabe. Pidió 50 cm; lo más que cabe es 35 cm.",
    });
  });

  it("de varias órdenes juntas no ofrece una sola", async () => {
    const one = { verb: "move_by", id: "e2", direction: "right", mm: 500 } as const;
    const got = await run(input("x", { why: "No cabe.", tried: [one, one] }));
    if (got.kind !== "ask") throw new Error();
    expect(got.options.every(({ command }) => command === undefined)).toBe(true);
  });
});

describe("lo que la IA entendió mal no se pone solo", () => {
  const walls = (more = {}) => ({
    kind: "finish",
    target: "r1:walls",
    material: "ceramica_blanca_20x20",
    ...more,
  });
  const sure = (step: object) => rungs([reply({ steps: [step] }), reply({ steps: [step] })]).ladder;

  it("lo que sí dijo, con su lugar y su altura, se pone", async () => {
    const said = "los muros con cerámica blanca 20x20 hasta 1,20 metros";
    expect(await run(input(said), sure(walls({ up_to_mm: 1200 })))).toMatchObject({ kind: "do" });
  });

  it.each([
    ["no le ponga cerámica blanca 20x20 a los muros", walls()],
    ["el piso con porcelanato gris 60x60", walls({ material: "porcelanato_gris_60x60" })],
    ["los muros con cerámica blanca 20x20", walls({ up_to_mm: 1200 })],
    ["los muros con cerámica blanca 20x20 hasta la mitad", walls()],
    ["no me gusta el piso así, sino más claro", { kind: "clear", target: "r1:walls" }],
    ["saque la terminación del piso", { kind: "clear", target: "r1:walls" }],
  ])("pregunta en vez de hacerlo: %s", async (said, step) => {
    const got = await run(input(said), sure(step));
    expect(got.kind).toBe("ask");
    expect(got.kind === "ask" && got.options.length).toBeGreaterThan(0);
  });

  it("un material que solo salió antes en la conversación no se vuelve a poner solo", async () => {
    const turns = [{ said: "los muros con cerámica blanca 20x20", answer: "Puse la cerámica." }];
    const got = await run(input("no me convence", { turns }), sure(walls()));
    expect(got.kind).toBe("ask");
  });

  it("«no corra el mesón» no ofrece correrlo, aunque ya se haya conversado", async () => {
    const turns = [{ said: "hola", answer: "Dígame." }];
    const said = "no corra el mesón 20 a la derecha";
    const got = await run(input(said, { turns }), sure(move(200)));
    expect(got.kind).toBe("ask");
    expect(JSON.stringify(got)).not.toContain('a la derecha"');
  });
});
