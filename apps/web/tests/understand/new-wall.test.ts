import { type PlanDoc, readPlan, type View } from "@arquiagent/plan-contract";
import rawL from "@arquiagent/plan-contract/fixtures/cocina-en-l.json" with { type: "json" };
import raw from "@arquiagent/plan-contract/fixtures/cocina-simple.json" with { type: "json" };
import { createFakeAiProvider, type ScriptedReply } from "@arquiagent/ai-adapter";
import { describe, expect, it } from "vitest";

import { asksWall, newWall } from "../../lib/understand/new-wall.ts";
import { planApplier, planResolver } from "../../lib/understand/resolver.ts";
import { understand } from "../../lib/understand/route.ts";

function kitchen(): PlanDoc {
  const read = readPlan(structuredClone(raw));
  if (!read.ok) throw new Error(read.detail);
  return read.plan;
}
const camera = {
  position: { x: 2500, y: 3900, z: 1600 },
  target: { x: 2500, y: 0, z: 1200 },
  fov_deg: 60,
};
const SCENE: View = { kind: "scene", camera };
const FLOOR: View = {
  kind: "scene",
  camera,
  hit: { entity_id: "r1", face: "top", point: { x: 3400, y: 2500, z: 0 } },
};
const PLAN: View = { kind: "plan", rotation_deg: 0 };

const read = (said: string, view: View = SCENE) =>
  newWall({
    said,
    doc: kitchen(),
    view,
    selected: [],
    hit: view.kind === "scene" ? view.hit : undefined,
  });
const command = (said: string, view: View = SCENE) => {
  const found = read(said, view);
  if (found?.kind !== "clear") throw new Error(JSON.stringify(found));
  return found.command;
};
const ask = (said: string, view: View = SCENE, replies: ScriptedReply[] | null = null) => {
  const ai = createFakeAiProvider({ replies: replies ?? [] });
  return understand(
    { said, selected: [], doc: kitchen(), view, awaiting: null },
    {
      resolve: planResolver,
      apply: planApplier,
      ai: replies === null ? null : { ai, model: "claude-haiku-5-5" },
      taught: async () => null,
      background: async () => ({ similar: [], lessons: [], knowledge: [] }),
    },
  );
};

/** La maqueta entera, desde una esquina: como se abre. */
const corner = (x: number, y: number): View => ({
  kind: "scene",
  camera: { position: { x, y, z: 6000 }, target: { x: 2500, y: 2000, z: 0 }, fov_deg: 45 },
});

describe("pedir un muro con la maqueta en diagonal", () => {
  it("vale el muro que está más hacia ese lado", () => {
    expect(command("agrega un muro a 1,50 del de la derecha", corner(500, 9000))).toMatchObject({
      at: { kind: "beside", wall_id: "w2", gap: 1500 },
    });
  });

  it("si dos quedan parecidos, pregunta cuál y conserva la medida", () => {
    const found = read("agrega un muro a 1,50 del de la derecha", corner(-3500, 8000));
    expect(found).toMatchObject({ kind: "ask", text: "¿Desde cuál muro mido?", sure: true });
    expect(JSON.stringify(found)).toMatch(/w1.*w2|w2.*w1|w2.*w3|w3.*w2/);
    expect(JSON.stringify(found)).toContain('"gap":1500');
  });
});

describe("de pie en un recinto de varios", () => {
  it("«el de la derecha» es el de ese recinto, frente a uno", () => {
    const loaded = readPlan(structuredClone(rawL));
    if (!loaded.ok) throw new Error(loaded.detail);
    const view: View = {
      kind: "scene",
      camera: {
        position: { x: 1700, y: 3800, z: 1500 },
        target: { x: 1700, y: 0, z: 1500 },
        fov_deg: 60,
      },
    };
    const said = "agrega un muro a 1 metro del de la derecha";
    expect(newWall({ said, doc: loaded.plan, view, selected: [], hit: undefined })).toMatchObject({
      kind: "clear",
      command: { at: { kind: "beside", wall_id: "w4", gap: 1000, space_id: "r1" } },
    });
  });
});

describe("mirando desde arriba", () => {
  it("la cámara sobre un recinto no lo elige", () => {
    const loaded = readPlan(structuredClone(rawL));
    if (!loaded.ok) throw new Error(loaded.detail);
    const from = (z: number): View => ({
      kind: "scene",
      camera: { position: { x: 1700, y: 3800, z }, target: { x: 1700, y: 0, z: 0 }, fov_deg: 45 },
    });
    const read = (z: number) =>
      newWall({
        said: "agrega un muro al medio, de lado a lado",
        doc: loaded.plan,
        view: from(z),
        selected: [],
        hit: undefined,
      });
    expect(JSON.stringify(read(1500))).toContain('"space_id":"r1"');
    expect(JSON.stringify(read(9000))).not.toContain("space_id");
  });
});

describe("pedir un muro", () => {
  it.each([
    "agrega un muro",
    "Agregue un muro acá",
    "pon otra pared a 2 metros del fondo",
    "quiero un tabique al medio",
    "¿puedes poner un muro aquí?",
    "divide la cocina en dos",
    "separa la cocina con un muro",
  ])("«%s» pide un muro", (said) => expect(asksWall(said)).toBe(true));

  it.each([
    "corre el muro 20 a la derecha",
    "no agregues un muro",
    "agregué un muro ayer",
    "pon la campana contra el muro",
    "borra el muro",
    "pon cerámica en el muro",
    "el maestro dice que hay que poner un muro",
    "por qué hay que poner un muro",
  ])("«%s» no", (said) => expect(asksWall(said)).toBe(false));

  it("a una distancia de un muro nombrado por su lado", () => {
    expect(command("agrega un muro a 1,50 del muro de la derecha")).toEqual({
      verb: "add_wall",
      at: { kind: "beside", wall_id: "w2", gap: 1500 },
    });
    expect(command("pon una pared a 80 cm de la pared del fondo").at).toEqual({
      kind: "beside",
      wall_id: "w1",
      gap: 800,
    });
    expect(command("agrega un muro a 2 metros del de la izquierda", PLAN).at).toMatchObject({
      wall_id: "w4",
      gap: 2000,
    });
  });

  it("al medio, con su sentido, su largo y su espesor", () => {
    expect(command("agrega un muro al medio, de lado a lado")).toEqual({
      verb: "add_wall",
      at: { kind: "middle" },
      run: "across",
    });
    expect(command("divide la cocina en dos con un muro hacia el fondo")).toEqual({
      verb: "add_wall",
      at: { kind: "middle", space_id: "r1" },
      run: "away",
    });
    expect(command("pon un muro de 2 metros al medio hacia el fondo de 15 de espesor")).toEqual({
      verb: "add_wall",
      at: { kind: "middle" },
      run: "away",
      length: 2000,
      thickness: 150,
    });
  });

  it("«acá» es donde tocó", () => {
    const at = { kind: "point", at: { x: 3400, y: 2500 } };
    expect(command("agrega un muro acá, de lado a lado", FLOOR)).toMatchObject({
      at,
      run: "across",
    });
    expect(command("agrega un muro", FLOOR)).toMatchObject({ at });
  });

  it("sin lugar, pregunta con respuestas para tocar", () => {
    const found = read("agrega un muro");
    expect(found).toMatchObject({
      kind: "ask",
      sure: true,
      commands: [
        { at: { kind: "middle" }, run: "across" },
        { at: { kind: "middle" }, run: "away" },
      ],
    });
  });

  it("lo que no se lee entero no se hace sin preguntar", () => {
    expect(read("agrega un muro de vidrio al medio de lado a lado")).toMatchObject({
      kind: "ask",
      sure: false,
    });
  });
});

describe("pedir un muro en modo maqueta", () => {
  it("propone el muro sobre el mismo plano, sin IA", async () => {
    const answer = await ask("agrega un muro a 3 metros del muro del fondo");
    expect(answer).toMatchObject({ level: "quick", kind: "ops" });
    if (answer.kind !== "ops") throw new Error("sin operaciones");
    const wall = Object.values(planApplier(kitchen(), answer.ops)!.walls).at(-1);
    expect(wall).toMatchObject({ kind: "new", a: { y: 3050 }, b: { y: 3050 } });
  });

  it("sin IA configurada pregunta por dónde va: no se lo pasa al que lee croquis", async () => {
    const answer = await ask("agrega un muro");
    expect(answer).toMatchObject({ kind: "question" });
    if (answer.kind !== "question") throw new Error("sin pregunta");
    expect(answer.options.map((item) => item.label)).toContain(
      "Agregar un muro al medio, de lado a lado",
    );
    expect(await ask("agrega un muro de vidrio")).toMatchObject({ kind: "question" });
  });

  it("con IA, lo que las reglas no leen lo entiende el modelo chico", async () => {
    const output = {
      commands: [{ verb: "add_wall", at: { kind: "beside", wall_id: "w1", gap: 3000 } }],
      question: null,
      beyond: null,
      confidence: 0.9,
    };
    const answer = await ask(
      "agrega un muro que quede separado 3 metros del muro del fondo para la bodega",
      SCENE,
      [{ output }],
    );
    expect(answer).toMatchObject({ level: "interpret", kind: "ops" });
  });

  it("la IA no puede inventar un muro que él no pidió", async () => {
    const output = {
      commands: [{ verb: "add_wall", at: { kind: "middle" }, run: "across" }],
      question: null,
      beyond: null,
      confidence: 0.9,
    };
    const answer = await ask("deja la cocina más ordenada", SCENE, [{ output }, { output }]);
    expect(answer).toMatchObject({ kind: "escalate" });
  });
});
