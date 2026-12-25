import type { ObjectRequest } from "@arquiagent/ai-adapter";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { Reading } from "../../lib/imports/contract";
import { cropOrder, DOUBTS_MAX, doubtsOf, planCrops } from "../../lib/imports/crop-plan";
import { askCrops, cropLimits } from "../../lib/imports/crops";
import { drawCrops } from "../../lib/imports/read-file";
import { reading } from "./fixture";

const ROOT = resolve(import.meta.dirname, "../../../../knowledge");

/** Figuras sin nombre en estos lugares, en mm. */
function unnamed(...places: Array<[number, number]>): Reading {
  const base = reading();
  const mine = base.pieces.map((p) => (p.id === "e1" ? { ...p, name: "Horno" } : p));
  return Reading.parse({
    ...base,
    ops: [
      ...base.ops,
      ...places.map(([x, y], i) => ({
        op: "equipment.place",
        id: `x${i}`,
        label: "Equipo",
        position: { x, y },
        rotation: 90,
        footprint: { w: 1000, d: 400 },
      })),
    ],
    pieces: [
      ...mine,
      ...places.map((_, i) => ({
        id: `x${i}`,
        kind: "equipment",
        name: "Equipo",
        sure: "assumed",
        why: "",
        clues: [],
      })),
    ],
    questions: [{ kind: "code", subject: "K200", text: "¿Cuál es?", at: [[300, 200]] }],
  });
}
const answer = (n: number, is = "furniture", sure = true) => ({
  n,
  is,
  name: "Banca",
  sure,
  why: "",
});
const usage = { inputTokens: 3000, outputTokens: 300 };
const IMAGES = new Map(Array.from({ length: 20 }, (_, i) => [`z${i + 1}`, "aGk="]));

describe("qué se le muestra a la IA", () => {
  it("solo lo que quedó sin saber qué es", () => {
    const doubts = doubtsOf(unnamed([2000, 2000]));
    expect(doubts.map(({ id, text }) => [id, text])).toEqual([
      ["x0", null],
      ["code:K200", "K200"],
    ]);
    // Girada 90°: 400 de ancho y 1000 de alto, a 10 mm por unidad.
    expect(doubts[0]?.points.map((p) => p.map(Math.round))).toEqual([
      [220, 150],
      [220, 250],
      [180, 250],
      [180, 150],
    ]);
    expect(planCrops({ ...unnamed(), questions: [] }, 16).crops).toEqual([]);
  });

  it("junta las dudas vecinas, parte las muchas y respeta el máximo", () => {
    const many = unnamed(
      ...Array.from({ length: DOUBTS_MAX + 3 }, (): [number, number] => [2000, 2000]),
      [50_000, 2000],
    );
    const all = planCrops(many, 16).crops.map(({ doubts }) => doubts.length);
    expect(all).toEqual([DOUBTS_MAX, 4, 1]);
    expect(planCrops(many, 1)).toMatchObject({ left: 5 });
    const [first] = planCrops(many, 16).crops;
    expect(first?.written).toContain("COCINA");
  });

  // El dibujo de verdad lo prueba `services/cad-worker/tests/test_plan_crops.py`.
  it("le manda al lector los recortes y recibe una imagen por cada uno", async () => {
    const folder = mkdtempSync(join(tmpdir(), "crops-program-"));
    try {
      const at = (name: string) => join(folder, name);
      const program = [
        "#!/bin/sh",
        `cat > "${at("request.json")}"`,
        `cp "$(sed -E 's/.*"path":"([^"]*)".*/\\1/' "${at("request.json")}")" "${at("order.json")}"`,
        `cat "${at("reply.json")}"`,
      ];
      writeFileSync(at("python"), `${program.join("\n")}\n`, { mode: 0o700 });
      writeFileSync(
        at("reply.json"),
        JSON.stringify({ version: 1, kind: "crops", crops: [{ id: "z1", png: "aGk=" }] }),
      );
      const env = { CAD_PYTHON: at("python"), PATH: "/usr/bin:/bin" };
      const plan = unnamed([2000, 2000]);
      const order = cropOrder(plan, planCrops(plan, 16).crops);

      expect(await drawCrops(order, { env })).toEqual(new Map([["z1", "aGk="]]));
      const read = (name: string): unknown => JSON.parse(readFileSync(at(name), "utf8"));
      expect(read("request.json")).toMatchObject({ kind: "crops" });
      expect(read("order.json")).toEqual(JSON.parse(JSON.stringify(order)));
      expect(order.crops[0]).toMatchObject({ id: "z1", marks: [{ n: 1 }, { n: 2 }] });

      writeFileSync(at("reply.json"), JSON.stringify({ version: 1, kind: "crops" }));
      await expect(drawCrops(order, { env })).rejects.toMatchObject({ code: "READ_FAILED" });
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe("lo que contesta la IA", () => {
  const { crops } = planCrops(unnamed([2000, 2000], [50_000, 2000], [90_000, 2000]), 16);
  const options = { model: "claude-sonnet-5-6", usd: 0.6, root: ROOT };

  it("cada respuesta vuelve a su pieza, y lo que no calza se bota", async () => {
    const asked: ObjectRequest[] = [];
    const { answers, usd, skipped } = await askCrops(
      crops,
      IMAGES,
      async (request) => {
        asked.push(request);
        return { output: { answers: [answer(1), answer(2, "unknown"), answer(9)] }, usage };
      },
      options,
    );
    expect(answers.map(({ id, is, sure }) => [id, is, sure]).sort()).toEqual([
      ["code:K200", "unknown", false],
      ["x0", "furniture", true],
      ["x1", "furniture", true],
      ["x2", "furniture", true],
    ]);
    expect(skipped).toEqual([]);
    expect(usd).toBeCloseTo(3 * 0.009, 6);
    // Sin pedirlo, las guías sin medir no van.
    expect(asked[0]?.system).not.toContain("Leer un plano como dibujante");
  });

  it("dos respuestas para el mismo número no valen", async () => {
    const twice = async () => ({ output: { answers: [answer(1), answer(1, "plant")] }, usage });
    expect((await askCrops(crops, IMAGES, twice, options)).answers).toEqual([]);
  });

  it("nunca pasa del tope", async () => {
    let calls = 0;
    const ask = async () => {
      calls += 1;
      return { output: { answers: [answer(1)] }, usage };
    };
    const { usd, skipped } = await askCrops(crops, IMAGES, ask, { ...options, usd: 0.02 });
    expect(calls).toBe(1);
    expect(usd).toBeLessThanOrEqual(0.02);
    expect(skipped).toHaveLength(2);
  });

  it("una zona que falla no bota a las demás", async () => {
    let calls = 0;
    const ask = async () => {
      calls += 1;
      return { output: calls === 1 ? { nada: true } : { answers: [answer(1)] }, usage };
    };
    const { answers, skipped } = await askCrops(crops, IMAGES, ask, { ...options, atOnce: 1 });
    expect(answers).toHaveLength(2);
    expect(skipped).toEqual(["z1"]);
  });

  it("si la persona se va, no se pregunta más", async () => {
    const ask = async () => Promise.reject(new Error("no se debía llamar"));
    const signal = AbortSignal.abort();
    const { skipped } = await askCrops(crops, IMAGES, ask, { ...options, signal });
    expect(skipped).toHaveLength(3);
  });

  it("viene apagada y con sus topes", () => {
    expect(cropLimits({})).toEqual({
      enabled: false,
      zones: 16,
      usd: 0.6,
      model: "claude-sonnet-5-6",
    });
    expect(
      cropLimits({ PLAN_CROPS: "on", PLAN_CROPS_MAX_ZONES: "40", PLAN_CROPS_MAX_USD: "x" }),
    ).toMatchObject({ enabled: true, zones: 16, usd: 0.6 });
  });
});
