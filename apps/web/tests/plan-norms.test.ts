import { type Doc, planDrawing, readRules } from "@arquiagent/plan-core";
import { describe, expect, it } from "vitest";

import { framing, markSpots, spread } from "../components/plan/finding-marks";
import { normFindings } from "../components/plan/norms";
import { piecesOf } from "../components/plan/pieces";
import { CHECKED_RULES, isMarked, reviewPlan } from "../components/plan/review";
import casinoFile from "../../../packages/plan-contract/fixtures/casino-isla.json";
import { kitchen } from "./stub-resolve";

const casino = casinoFile as unknown as Doc;

describe("Revíselo con las normas", () => {
  const found = reviewPlan(casino);

  it("dice que la campana del casino deja 30 cm afuera", () => {
    const hood = found.find((item) => item.text.includes("no cubre"));
    expect(hood).toMatchObject({
      level: "norm",
      text: "«campana central» no cubre completo «cocina 6 platos»: quedan 30 cm afuera por el lado izquierdo.",
      ids: ["e5", "e1"],
      at: { x: 1850, y: 2300 },
      source: { kind: "norm" },
    });
  });
  it("cada aviso trae su fuente y nunca un id", () => {
    const norms = found.filter(({ level }) => level === "norm");
    expect(norms).toHaveLength(5);
    for (const { text, source } of norms) {
      expect(source?.text).toBeTruthy();
      expect(text).not.toMatch(/\b[a-z]\d+\b/);
      expect(text).not.toMatch(/undefined|NaN/);
    }
  });
  it("un pasillo angosto se avisa una sola vez", () => {
    expect(found.filter(({ text }) => text.includes("pasillo"))).toHaveLength(1);
  });
  it("pide la altura de una campana que no la tiene", () => {
    const doc = structuredClone(casino);
    delete doc.equipment.e5?.base_z;
    expect(reviewPlan(doc)).toContainEqual({
      level: "missing",
      text: "Falta a qué altura cuelga «campana central».",
      ids: ["e5"],
    });
  });
  it("sin reglas no dice nada de normas", () => {
    expect(normFindings(casino, (id) => id, readRules({}).rules)).toEqual([]);
  });
  it("lista con qué medidas revisa, y cuáles faltan por confirmar", () => {
    expect(CHECKED_RULES).toContainEqual(
      expect.objectContaining({ title: "Ancho mínimo de un pasillo", value: "90 cm" }),
    );
    expect(CHECKED_RULES.some(({ source }) => source.kind === "reference")).toBe(true);
  });
});

describe("las marcas sobre el plano", () => {
  const found = reviewPlan(casino);
  const pieces = piecesOf(casino, planDrawing(casino));

  it("llevan el número de la lista y van en el lugar del problema", () => {
    const spots = markSpots(found, pieces);
    expect(spots.map(({ index }) => index)).toEqual(
      found.flatMap((item, index) => (isMarked(item) ? [index] : [])),
    );
    for (const { index, at } of spots) {
      if (found[index]?.at) expect(at).toEqual(found[index]?.at);
    }
  });
  it("dos avisos sobre la misma pieza no se tapan", () => {
    const spot = { at: { x: 100, y: 50 }, text: "", level: "look" as const };
    const placed = spread([0, 1, 2].map((index) => ({ ...spot, index })));
    expect(placed.map(({ at }) => at.x)).toEqual([100, 128, 156]);
    const far = { ...spot, index: 3, at: { x: 300, y: 50 } };
    expect(spread([{ ...spot, index: 0 }, far])[1]?.at).toEqual(far.at);
  });
  it("lo que falta por anotar no se marca", () => {
    const list = reviewPlan(kitchen());
    expect(list.some(({ level }) => level === "missing")).toBe(true);
    expect(markSpots(list, []).filter(({ level }) => level === "missing")).toEqual([]);
  });
  it("tocar uno lo deja al medio, sin acercarse de más ni alejarse", () => {
    const view = { min_x: 0, min_y: 0, max_x: 8000, max_y: 5000 };
    const size = { width: 824, height: 524 };
    const near = framing(view, size, { x0: 4000, y0: 2500, x1: 4010, y1: 2510 });
    expect(near.zoom).toBe(3);
    expect(near.rx).toBeCloseTo(0.5, 2);
    expect(near.ry).toBeCloseTo(0.5, 2);
    expect(framing(view, size, { x0: 0, y0: 0, x1: 8000, y1: 5000 }).zoom).toBe(1);
  });
});
