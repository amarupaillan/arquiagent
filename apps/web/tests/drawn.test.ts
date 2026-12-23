import { draftDrawing, planDrawing } from "@arquiagent/plan-core";
import { describe, expect, it } from "vitest";

import { drawingOf } from "../components/plan/drawn";
import { piecesOf } from "../components/plan/pieces";
import { kitchen } from "./understand/fixture";

const doc = kitchen() as unknown as Parameters<typeof drawingOf>[0];

describe("el dibujo de un plano", () => {
  it("se calcula una sola vez mientras el plano sea el mismo", () => {
    expect(drawingOf(doc)).toBe(drawingOf(doc));
    expect(drawingOf(doc)).toEqual(planDrawing(doc));
  });

  it("otro plano trae otro dibujo", () => {
    const moved = structuredClone(doc);
    moved.equipment.e2!.position.x += 200;
    expect(drawingOf(moved)).not.toEqual(drawingOf(doc));
  });

  it("las piezas que se tocan salen iguales sin acomodar los nombres", () => {
    expect(piecesOf(doc, draftDrawing(doc))).toEqual(piecesOf(doc, planDrawing(doc)));
  });
});
