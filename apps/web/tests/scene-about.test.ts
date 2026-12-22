import type { SceneAnswer } from "@arquiagent/scene-core";
import { describe, expect, it } from "vitest";

import simple from "../../../packages/plan-contract/fixtures/cocina-simple.json";
import { readPlan } from "../../../packages/plan-contract/src/index";
import { askedPiece } from "../components/scene/about";

const read = readPlan(simple);
if (!read.ok) throw new Error(read.detail);
const plan = read.plan;

const asks = (...targets: string[]): SceneAnswer => ({
  kind: "question",
  text: "¿Cuál de estas?",
  options: targets.map((target) => ({ label: target, ops: [{ op: "finish.clear", target }] })),
});

describe("de qué pieza pregunta la maqueta", () => {
  it("nombra la pieza cuando es una sola", () => {
    expect(askedPiece(plan, asks("e1", "e1"))).toBe("Lavaplatos");
  });

  it("no nombra nada si son varias o es una superficie", () => {
    expect(askedPiece(plan, asks("e1", "e2"))).toBeNull();
    expect(askedPiece(plan, asks("w1:left"))).toBeNull();
    expect(askedPiece(plan, { kind: "question", text: "¿Dónde?", options: [] })).toBeNull();
  });
});
