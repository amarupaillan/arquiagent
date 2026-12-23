import { type Doc, planDrawing, readRules } from "@arquiagent/plan-core";
import { describe, expect, it } from "vitest";

import { framing, markSpots, spreadMarks } from "../components/plan/finding-marks";
import { normFindings } from "../components/plan/norms";
import { piecesOf } from "../components/plan/pieces";
import { CHECKED_RULES, isMarked, reviewPlan, sameFinding } from "../components/plan/review";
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
  it("entre dos máquinas muy juntas nombra también la norma", () => {
    expect(found.find(({ text }) => text.includes("pasillo"))?.text).toMatch(
      /Lo mínimo son 90 cm\. Son dos máquinas: .* la norma pide 1,5/,
    );
  });
  it("solo se llama norma a lo que dice el decreto: un horno que asoma es referencia", () => {
    const doc = structuredClone(casino);
    const range = doc.equipment.e1;
    if (range) range.label = "horno combi";
    const short = reviewPlan(doc).find(({ text }) => text.includes("no cubre"));
    expect(short?.source?.kind).toBe("reference");
  });
  it("sigue al mismo aviso aunque cambie de lugar en la lista", () => {
    const picked = found.find(({ text }) => text.includes("no cubre"));
    const doc = structuredClone(casino);
    if (doc.equipment.e11) doc.equipment.e11.label = "mesón";
    const after = reviewPlan(doc);
    const at = after.findIndex((item) => picked && sameFinding(item, picked));
    expect(after[at]?.text).toBe(picked?.text);
    expect(at).not.toBe(picked ? found.indexOf(picked) : -1);
  });
  it("sigue al mismo aviso mientras se corrige y cambia la medida", () => {
    const picked = found.find(({ text }) => text.includes("no cubre"));
    const doc = structuredClone(casino);
    if (doc.equipment.e5) doc.equipment.e5.position.x -= 100;
    const after = reviewPlan(doc).find((item) => picked && sameFinding(item, picked));
    expect(after?.text).toContain("quedan 20 cm afuera");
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
  it("dos problemas en el mismo punto se ven los dos", () => {
    const at = { x: 100, y: 100 };
    const spots = [0, 1, 2].map((index) => ({ index, at, text: "", level: "norm" as const }));
    expect(spreadMarks(spots).map((spot) => spot.at.x)).toEqual([100, 126, 152]);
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
