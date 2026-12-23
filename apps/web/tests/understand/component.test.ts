import { createFakeAiProvider } from "@arquiagent/ai-adapter";
import type { PlanDoc } from "@arquiagent/plan-contract";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WallPoints } from "../../components/plan/layers/properties.tsx";

import { planDrawingOf } from "../../lib/understand/drawing.ts";
import { componentTalk, type Turn } from "../../lib/understand/component-talk.ts";
import { planApplier, planResolver } from "../../lib/understand/resolver.ts";
import { type Answer, understand, type Understood } from "../../lib/understand/route.ts";
import { readServices } from "../../lib/understand/services.ts";
import { kitchen, PLAN_VIEW } from "./fixture.ts";

function withPiece(label: string, extra: object = {}): PlanDoc {
  const doc = kitchen();
  doc.equipment.ex = {
    id: "ex",
    label,
    footprint: { w: 1200, d: 400 },
    height: 1800,
    position: { x: 1500, y: 2500 },
    rotation: 0,
    provisional: true,
    ...extra,
  };
  return doc;
}

interface Asked {
  said: string;
  doc: PlanDoc;
  base?: PlanDoc;
  selected?: boolean;
  recent?: Turn[];
}
/** Una frase sobre `ex`, con lo que contestaría la IA en cada vuelta. */
async function say({ said, doc, base, selected = true, recent = [] }: Asked, ...edits: object[]) {
  const ai = createFakeAiProvider({
    replies: edits.map((edit) => ({
      output: {
        edit: null,
        question: null,
        explain: null,
        other: null,
        confidence: 0.9,
        ...("edit" in edit || "question" in edit || "other" in edit || "explain" in edit
          ? edit
          : { edit: { id: "ex", changes: [], ...edit } }),
      },
    })),
  });
  const answer = await understand(
    {
      said,
      doc,
      base,
      recent,
      selected: selected ? [{ id: "ex", type: "equipment" }] : [],
      view: PLAN_VIEW,
      awaiting: null,
    },
    {
      resolve: planResolver,
      apply: planApplier,
      drawing: planDrawingOf,
      ai: { ai, model: "claude-haiku-5-5" },
      taught: async () => null,
      background: async () => ({ similar: [], lessons: [], knowledge: [] }),
    },
  );
  return { answer, calls: ai.calls, prompts: ai.calls.map((call) => JSON.stringify(call)) };
}
function done(answer: Understood | Answer, doc: PlanDoc) {
  if (answer.kind !== "ops") throw new Error(JSON.stringify(answer));
  const next = planApplier(doc, answer.ops);
  if (!next) throw new Error("no se pudo aplicar");
  return { next, piece: next.equipment.ex!, said: answer.said };
}
const grid = { kind: "grid" };

describe("cambiar cómo está hecha una pieza", () => {
  it("la repisa sólida pasa a rejilla con las mismas medidas", async () => {
    const doc = withPiece("Repisa mural", { height: 40, base_z: 1500, mount: "wall" });
    const { answer } = await say(
      { said: "cámbiala por una de rejilla", doc },
      { changes: [{ part: "shelf", surface: grid }] },
    );
    const { piece } = done(answer, doc);
    expect(piece.component?.parts.shelf?.surface).toEqual(grid);
    expect(piece.footprint).toEqual(doc.equipment.ex?.footprint);
    expect(piece.height).toBe(40);
  });

  it("si la IA pierde un número que él dijo, se le devuelve y no se hace a medias", async () => {
    const doc = withPiece("Estantería");
    const { answer, calls, prompts } = await say(
      { said: "que tenga cinco niveles de rejilla", doc },
      { changes: [{ part: "shelf", surface: grid }] },
      { changes: [{ part: "shelf", count: 5, surface: grid }] },
    );
    expect(calls).toHaveLength(2);
    expect(prompts[1]).toContain("Él dijo 5 y no está en tu respuesta");
    expect(done(answer, doc).piece.component?.parts.shelf).toEqual({ count: 5, surface: grid });
  });

  it("una medida que él no dijo no entra", async () => {
    const doc = withPiece("Estantería");
    const { prompts } = await say(
      { said: "los niveles de rejilla", doc },
      { changes: [{ part: "shelf", surface: { ...grid, pitch: 33 } }] },
      { changes: [{ part: "shelf", surface: grid }] },
    );
    expect(prompts[1]).toContain("surface.pitch = 33 y él no dijo eso");
  });

  it("lo que no se puede se dice, y lo demás se hace", async () => {
    const doc = withPiece("Mesón");
    const { answer } = await say(
      { said: "cubierta de granito con el logo grabado", doc },
      { changes: [{ part: "top", material: "granito" }], missing: ["el logo grabado"] },
    );
    expect(done(answer, doc).said).toMatch(/No pude: el logo grabado/);
  });

  it("una pregunta sin opciones para tocar no llega a la pantalla", async () => {
    const doc = withPiece("Estantería");
    const option = (n: number) => ({ id: "ex", changes: [{ part: `shelf_${n}`, surface: grid }] });
    const { answer, calls } = await say(
      { said: "una repisa de rejilla", doc },
      { question: { text: "¿Cuál de estas?", options: [] } },
      { question: { text: "¿Cuál nivel?", options: [option(1), option(2)] } },
    );
    expect(calls).toHaveLength(2);
    if (answer.kind !== "question") throw new Error(JSON.stringify(answer));
    expect(answer.options.map(({ label }) => label)).toEqual([
      expect.stringContaining("nivel 1"),
      expect.stringContaining("nivel 2"),
    ]);
  });

  it("si nunca contesta algo que sirva, avisa que no cambió nada", async () => {
    const doc = withPiece("Estantería");
    const bad = { changes: [{ part: "turbina", hidden: true }] };
    const { answer } = await say({ said: "sin la repisa rara", doc }, bad, bad, bad);
    expect(answer).toMatchObject({ kind: "cannot", final: true });
    expect(answer.kind === "cannot" && answer.message).toContain("no cambié nada");
  });

  it("con dos iguales y ninguna elegida, pregunta en cuál", async () => {
    const doc = withPiece("Estantería");
    doc.equipment.ey = { ...doc.equipment.ex!, id: "ey", position: { x: 3000, y: 2500 } };
    const { answer } = await say(
      { said: "la estantería de rejilla", doc, selected: false },
      { changes: [{ part: "shelf", surface: grid }] },
    );
    if (answer.kind !== "question") throw new Error(JSON.stringify(answer));
    expect(answer.options.map(({ command }) => "id" in command && command.id)).toEqual([
      "ex",
      "ey",
    ]);
  });

  it("un producto de marca no se modifica: ofrece la copia con el cambio adentro", async () => {
    const doc = withPiece("Estantería Metro Super Erecta", { catalog_id: "metro-1" });
    const { answer } = await say(
      { said: "los niveles de rejilla", doc },
      { changes: [{ part: "shelf", surface: grid }] },
    );
    if (answer.kind !== "question") throw new Error(JSON.stringify(answer));
    expect(answer.text).toContain("no se modifica");
    expect(JSON.stringify(answer.options)).toContain('"grid"');
  });
});

/** El mismo tropiezo del chat real del piso, pero con una repisa. */
describe("una conversación entera sobre una repisa", () => {
  it("entiende lo que se corrige de a poco y no pierde ningún dato", async () => {
    const doc = withPiece("Estantería");
    const recent: Turn[] = [];
    const turn = async (said: string, seen: PlanDoc, base: PlanDoc, ...edits: object[]) => {
      const result = await say({ said, doc: seen, base, selected: false, recent }, ...edits);
      const text =
        result.answer.kind === "ops"
          ? result.answer.said
          : result.answer.kind === "question"
            ? result.answer.text
            : "";
      recent.push({ said, answer: text, ids: ["ex"] });
      return result;
    };

    const first = await turn(
      "La estantería de rejilla, pero con varillas cada 20 milímetros",
      doc,
      doc,
      // Perdió los 20: es la falla del piso. No puede pasar callada.
      { changes: [{ part: "shelf", surface: grid }] },
      { changes: [{ part: "shelf", surface: { ...grid, pitch: 20 } }] },
    );
    expect(first.calls).toHaveLength(2);
    const one = done(first.answer, doc);
    expect(one.piece.component?.parts.shelf?.surface).toEqual({ kind: "grid", pitch: 20 });
    expect(one.said).toContain("cada 20 mm");

    // Sin nombrarla ni tocarla: se entiende por lo que se viene conversando.
    const second = await turn("No, que sea solo la segunda", one.next, doc, {
      changes: [
        { part: "shelf", surface: null },
        { part: "shelf_2", surface: { ...grid, pitch: 20 } },
      ],
    });
    expect(second.prompts[0]).toContain("Antes del último cambio");
    expect(second.prompts[0]).toContain("varillas cada 20 milímetros");
    const two = done(second.answer, one.next);
    expect(two.piece.component?.parts).toEqual({
      shelf_2: { surface: { kind: "grid", pitch: 20 } },
    });

    const third = await turn("y la última con ganchitos para poner bandeja", two.next, one.next, {
      changes: [{ part: "shelf_1", surface: { kind: "hooks" } }],
    });
    expect(done(third.answer, two.next).piece.component?.parts).toMatchObject({
      shelf_1: { surface: { kind: "hooks" } },
      shelf_2: { surface: { kind: "grid", pitch: 20 } },
    });
  });
});

describe("un muro por dentro", () => {
  const wall = async (said: string, selected: string[], ...edits: object[]) => {
    const doc = kitchen();
    const ai = createFakeAiProvider({
      replies: edits.map((edit) => ({
        output: { edit, question: null, explain: null, other: null, confidence: 0.9 },
      })),
    });
    const answer = await understand(
      {
        said,
        doc,
        selected: selected.map((id) => ({ id, type: "wall" as const })),
        view: PLAN_VIEW,
        awaiting: null,
      },
      {
        resolve: planResolver,
        apply: planApplier,
        drawing: planDrawingOf,
        ai: { ai, model: "claude-haiku-5-5" },
        taught: async () => null,
        background: async () => ({ similar: [], lessons: [], knowledge: [] }),
      },
    );
    return { answer, doc, calls: ai.calls };
  };
  const [id] = Object.keys(kitchen().walls) as [string];

  it("un desagüe y una ventilación son puntos del muro elegido, sin gastar en la IA", async () => {
    for (const [said, service, name] of [
      ["ponle un desagüe", "drain", "desagüe"],
      ["agrégale una ventilación al muro", "exhaust", "ventilación"],
    ] as const) {
      const { answer, doc, calls } = await wall(said, [id]);
      if (answer.kind !== "ops") throw new Error(JSON.stringify(answer));
      expect(calls).toHaveLength(0);
      expect(answer.said).toMatch(/supuesto/);
      const next = planApplier(doc, answer.ops)!;
      expect(next.walls[id]?.component).toBeUndefined();
      const [point] = Object.values(next.services ?? {});
      expect(point).toMatchObject({ service, host: { on: "wall", wall_id: id } });
      const html = renderToStaticMarkup(
        createElement(WallPoints, {
          ...{ doc: next, id, disabled: false },
          onCommand: () => undefined,
          onPick: () => undefined,
        }),
      );
      expect(html.toLowerCase()).toContain(`ver ${service === "drain" ? "el" : "la"} ${name}`);
      expect(html).toContain("lugar supuesto");
    }
  });

  it("lo que la IA arma como parte también queda como punto, con lo que dijo", async () => {
    const shape = {
      kind: "tube",
      axis: "y",
      x: { at: "start", gap: 300, size: 50 },
      y: { at: "center" },
      z: { at: "start", gap: 400, size: 50 },
    };
    const said = "ponle un desagüe de 50 mm a 30 cm de la izquierda y a 40 cm del piso";
    const { answer, doc } = await wall(said, [id], {
      id,
      changes: [{ part: "drain_1", name: "desagüe", shape }],
    });
    if (answer.kind !== "ops") throw new Error(JSON.stringify(answer));
    const next = planApplier(doc, answer.ops);
    expect(next?.walls[id]?.component).toBeUndefined();
    expect(Object.values(next?.services ?? {})).toMatchObject([
      {
        service: "drain",
        label: "desagüe de 50 mm",
        host: { on: "wall", wall_id: id, offset: 300, z: 400 },
      },
    ]);
  });

  it("lo que la IA inventa para completar la forma no queda como dicho", async () => {
    const shape = {
      kind: "tube",
      axis: "y",
      x: { at: "start", gap: 300, size: 50 },
      y: { at: "center" },
      z: { at: "center", gap: 400, size: 50 },
    };
    const approx = "ubicación y medidas supuestas";
    const { answer, doc } = await wall(
      "ponle un desagüe de 50 mm, por favor, que atraviese",
      [id],
      {
        id,
        changes: [{ part: "drain_1", name: "desagüe", shape, approx }],
      },
    );
    if (answer.kind !== "ops") throw new Error(JSON.stringify(answer));
    const next = planApplier(doc, answer.ops)!;
    const [point] = Object.values(next.services ?? {});
    expect(point?.label).toBe("desagüe de 50 mm");
    expect(point?.host).not.toHaveProperty("z");
    expect(answer.said).toMatch(/supuesto/);
  });

  it("poner, ponerle diámetro y sacar no gastan en la IA", async () => {
    const first = await wall("ponle un desagüe de 50 mm a 40 cm del piso", [id]);
    if (first.answer.kind !== "ops") throw new Error(JSON.stringify(first.answer));
    const doc = planApplier(first.doc, first.answer.ops)!;
    expect(Object.values(doc.services ?? {})).toMatchObject([
      { label: "desagüe de 50 mm", host: { z: 400 } },
    ]);
    const order = (said: string, plan: PlanDoc, hit?: { x: number; y: number }) =>
      readServices({
        ...{ said, doc: plan, view: PLAN_VIEW, selected: [{ id, type: "wall" }] },
        ...(hit ? { hit: { entity_id: id, point: { ...hit, z: 0 } } } : {}),
      });
    const [point] = Object.keys(doc.services ?? {});
    for (const said of ["sácale el desagüe", "elimina el desagüe de este muro"]) {
      expect(order(said, doc)?.commands).toEqual([{ verb: "delete", id: point }]);
    }
    const none = await wall("quítale la ventilación", [id]);
    expect(none.answer).toMatchObject({
      kind: "cannot",
      message: expect.stringMatching(/no tiene ventilación/),
    });
    expect(none.calls).toHaveLength(0);
    // Si tocó un lugar del muro, va en ese lugar.
    expect(order("pon un desagüe", doc, { x: 1000, y: 0 })?.commands).toMatchObject([
      { at: { x: 1000, y: 0 } },
    ]);
  });

  it("el revestimiento y el espesor cambian juntos", async () => {
    // Sin equipos apoyados: al engrosar uno que los tiene, chocarían.
    const free = "w5";
    const { answer, doc } = await wall("revestido en acero y de 20 centímetros", [free], {
      id: free,
      changes: [{ part: "cladding", material: "acero_inoxidable" }],
      size: { depth: 200 },
    });
    if (answer.kind !== "ops") throw new Error(JSON.stringify(answer));
    const next = planApplier(doc, answer.ops)?.walls[free];
    expect(next?.thickness).toBe(200);
    expect(next?.component?.parts.cladding?.material).toBe("acero_inoxidable");
  });

  it("sin saber qué muro es, pide tocarlo y no gasta en la IA", async () => {
    const { answer, calls } = await wall("ponle una ventilación al muro", []);
    expect(answer).toMatchObject({ kind: "cannot", final: true });
    expect(calls).toHaveLength(0);
  });

  it("no se queda con lo que es de otro", () => {
    const talk = (said: string, selected: string[]) =>
      componentTalk({ said, doc: kitchen(), selected });
    for (const said of ["agrega un muro de ladrillo", "pon el piso de cerámica", "corre el muro"]) {
      expect(talk(said, [id]), said).toBeNull();
    }
    expect(talk("píntalo gris", [id])).toEqual({ ids: [id], told: true, finish: true });
    expect(talk("pintura blanca en los muros", [])).toMatchObject({ finish: true, which: true });
    expect(talk("ponle una ventilación al muro", [])?.finish).toBeUndefined();
    expect(talk("ponle un desagüe", ["e2"])?.ids).toEqual(["e2"]);
  });
});
