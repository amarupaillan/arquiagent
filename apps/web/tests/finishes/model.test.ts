import { AiError } from "@arquiagent/ai-adapter";
import { colourNamed, sceneOf } from "@arquiagent/scene-core";
import { describe, expect, it } from "vitest";

import { checkReply, type FinishInput, placesOf, readFinish } from "../../lib/finishes/model.ts";
import { kitchen } from "../understand/fixture.ts";

const plan = {
  ...kitchen(),
  finishes: { "*:floor": { material: "porcelanato", color: "#404040" } },
};
const input: FinishInput = {
  said: "no, más chicas y con junta negra",
  talk: { plan, scene: sceneOf(plan), space: "*", last: ["*:floor"] },
  turns: [{ said: "piso gris oscuro", answer: "Porcelanato gris oscuro en el piso." }],
};
const reply = (more: object) => ({
  about: "finish",
  changes: [],
  question: null,
  not_done: [],
  ...more,
});
const check = (more: object) => checkReply(reply(more), input, placesOf(plan));
const respond = (...outputs: unknown[]) => {
  const prompts: string[] = [];
  const ai = {
    generateObject: async ({ prompt }: { prompt: unknown }) => {
      prompts.push(String(prompt));
      const output = outputs.shift();
      if (output instanceof Error) throw output;
      return {
        output,
        usage: { inputTokens: 1, outputTokens: 1 },
        model: "m",
        stopReason: null,
      } as never;
    },
  };
  return { prompts, deps: { ai, model: "m" } };
};

describe("lo que responde la IA chica se comprueba", () => {
  it("cambia solo lo dicho y conserva lo que había", () => {
    const change = { target: "*:floor", tile_mm: { w: 200, h: 200 }, joint_color: "negro" };
    expect(check({ changes: [change] })).toMatchObject({
      kind: "ops",
      ops: [
        {
          target: "*:floor",
          finish: {
            material: "porcelanato",
            color: "#404040",
            tile: { w: 200, h: 200 },
            joint: { color: colourNamed("negro")!.hex },
          },
        },
      ],
    });
  });

  it.each([
    [{ target: "e99", material: "cobre" }, "Lugares"],
    [{ target: "e2", material: "oro" }, "Materiales"],
    [{ target: "e2", material: "cobre", tile_mm: { w: 200, h: 200 } }, "palmetas"],
    [{ target: "e2", material: "pintura", color: "color invento" }, "No conozco"],
    [{ material: "cobre" }, "target o zone"],
    [{ target: "e2", clear: true }, "no tiene"],
  ])("rechaza %j", (change, why) => {
    const read = check({ changes: [change] });
    expect("problems" in read && read.problems.join(" ")).toContain(why);
  });

  it("lo que no pudo hacer se dice antes de poner el resto", () => {
    const read = check({
      changes: [{ target: "e2/top", material: "cuarzo-blanco" }],
      not_done: ["Silestone no lo tengo: puse cuarzo."],
    });
    expect(read).toMatchObject({ kind: "question", options: [{ ops: [{ target: "e2/top" }] }] });
    expect((read as { text: string }).text).toContain("Silestone no lo tengo");
  });

  it("no acepta quedarse sin decir nada, ni preguntar sin opciones", () => {
    expect(check({})).toHaveProperty("problems");
    expect(check({ question: { text: "¿Cuál?", options: [] } })).toHaveProperty("problems");
  });

  it("una zona se calcula en código", () => {
    const zone = { kind: "around", piece: "e2" };
    expect(check({ changes: [{ zone, material: "epoxico", color: "rojo" }] })).toMatchObject({
      kind: "ops",
      ops: [{ op: "zone.add" }],
    });
  });
});

describe("pedírselo a la IA", () => {
  const good = reply({ changes: [{ target: "*:floor", tile_mm: { w: 100, h: 100 } }] });

  it("le manda la conversación, y con un error le dice cuál fue", async () => {
    const { prompts, deps } = respond(reply({ changes: [{ target: "e99" }] }), good);
    expect(await readFinish(input, deps)).toMatchObject({ kind: "ops" });
    expect(prompts[0]).toContain("piso gris oscuro");
    expect(prompts[1]).toContain("e99 no está");
  });

  it("dos respuestas malas no cambian nada", async () => {
    const { deps } = respond({}, {});
    expect(await readFinish(input, deps)).toEqual({ kind: "unclear" });
  });

  it("si no contesta, se sabe; si no es de esto, también", async () => {
    const down = respond(new AiError("PROVIDER_ERROR" as never, "caída"));
    expect(await readFinish(input, down.deps)).toEqual({ kind: "unavailable" });
    const other = respond(reply({ about: "other" }));
    expect(await readFinish(input, other.deps)).toEqual({ kind: "other" });
  });
});
