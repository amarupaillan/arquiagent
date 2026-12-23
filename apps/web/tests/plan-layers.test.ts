import { type PlanDoc, readPlan } from "@arquiagent/plan-contract";
import raw from "@arquiagent/plan-contract/fixtures/cocina-instalada.json" with { type: "json" };
import { apply, type Doc, planDrawing, resolveCommand, SERVICE_KINDS } from "@arquiagent/plan-core";
import { describe, expect, it } from "vitest";

import { selectAt } from "../components/plan/hit";
import { hiddenNow, layersOf, looksOf, withoutLayers } from "../components/plan/layers/state";
import { toolsFor } from "../components/plan/piece-tools";
import { describePiece, floorCommand, measureCommand, piecesOf } from "../components/plan/pieces";
import { reviewPlan } from "../components/plan/review";
import { removedShapes } from "../lib/plans/removed";
import { PLAN_VIEW } from "../lib/plans/run-command";
import { changedIds, standingIds } from "../lib/plans/state";

const read = readPlan(structuredClone(raw));
if (!read.ok) throw new Error(read.detail);
const doc = read.plan as PlanDoc & Doc;
const drawing = planDrawing(doc);
const pieces = piecesOf(doc, drawing);

const after = (...args: Parameters<typeof measureCommand>): Doc => {
  const done = resolveCommand(args[0], measureCommand(...args), PLAN_VIEW);
  if (done.kind !== "ops") throw new Error(JSON.stringify(done));
  const next = apply(args[0], done.ops);
  if (!next.ok) throw new Error(next.error.message);
  return next.value;
};

describe("capas", () => {
  it("son las que tiene el plano, y sin instalaciones no hay ninguna", () => {
    expect(layersOf(doc)).toEqual(SERVICE_KINDS);
    const { services, ...rest } = doc;
    expect(services).toBeDefined();
    expect(layersOf(rest as Doc)).toEqual([]);
  });

  it.each(SERVICE_KINDS)("apagar %s saca solo sus puntos", (kind) => {
    const seen = withoutLayers(drawing, new Set([kind]));
    expect(seen.services?.some((item) => item.service === kind)).toBe(false);
    expect(seen.services).toHaveLength(
      drawing.services!.filter((item) => item.service !== kind).length,
    );
    expect({ ...seen, services: null }).toEqual({ ...drawing, services: null });
    expect(looksOf(new Set([kind]))).toEqual([`service_${kind}`]);
  });

  it("una capa apagada se ve igual si en ella hay un cambio por aceptar", () => {
    const off = new Set(["gas", "power"] as const);
    expect([...hiddenNow(off, [doc], [])]).toEqual(["gas", "power"]);
    expect([...hiddenNow(off, [doc], ["p3"])]).toEqual(["power"]);
  });
});

describe("elegir", () => {
  it("un punto se elige sobre su equipo, y un desnivel solo donde no hay nada", () => {
    const point = drawing.services!.find((item) => item.id === "p4")!;
    expect(selectAt(pieces, point.center, 0.1, null)).toBe("p4");
    expect(selectAt(pieces, { x: 6000, y: 2500 }, 0.1, null)).toBe("f2");
    expect(selectAt(pieces, { x: 2000, y: 4300 }, 0.1, null)).toBe("s1");
  });

  it("dice qué es, dónde va y qué se le puede hacer", () => {
    const seen = (id: string) => {
      const info = describePiece(doc, id)!;
      return [info.name, info.size, toolsFor(info)];
    };
    expect(seen("p1")).toEqual(["Punto de agua fría", "en el muro", ["move", "measure"]]);
    expect(seen("p6")).toEqual(["Canaleta", "2,60 × 0,20 m", ["move", "measure", "turn"]]);
    expect(seen("f2")).toEqual(["Desnivel", "+0,30", ["measure"]]);
    expect(seen("f3")).toEqual(["Gradas", "2 gradas +0,30", ["measure"]]);
  });
});

describe("cambiar medidas", () => {
  it("la altura de un punto y cuánto sube un piso", () => {
    expect(after(doc, "p1", "height", 450).services?.p1?.host).toMatchObject({ z: 450 });
    expect(after(doc, "f2", "rise", 150).floor_levels?.f2?.shape).toEqual({ kind: "flat", z: 150 });
    expect(after(doc, "f3", "rise", 360).floor_levels?.f3?.shape).toMatchObject({
      kind: "steps",
      count: 2,
      to_z: 360,
    });
  });

  it("un piso que baja sigue bajando al cambiar cuánto, y se puede dar vuelta", () => {
    const low = structuredClone(doc);
    low.floor_levels!.f2!.shape = { kind: "flat", z: -100 };
    expect(describePiece(low, "f2")?.measures).toMatchObject([{ label: "Cuánto baja", mm: 100 }]);
    expect(after(low, "f2", "rise", 50).floor_levels?.f2?.shape).toEqual({ kind: "flat", z: -50 });
    expect(floorCommand(doc, "f2", -300)).toMatchObject({ to: { kind: "flat", mm: -300 } });
  });
});

describe("cambios y revisión", () => {
  it("lo que cambió, lo que se fue y lo que sigue incluyen puntos y desniveles", () => {
    const next = structuredClone(doc);
    delete next.services!.p3;
    delete next.floor_levels!.f3;
    next.services!.p1!.label = "Llave";
    expect(changedIds(doc, next)).toEqual(["p1"]);
    expect(standingIds(next, ["p1", "p3", "f2", "f3"])).toEqual(["p1", "f2"]);
    const gone = removedShapes(doc, next);
    expect(gone?.services?.map((item) => item.id)).toEqual(["p3"]);
    expect(gone?.levels?.map((item) => item.id)).toEqual(["f3"]);
  });

  it("avisa lo que falta sin decir que está malo", () => {
    const next = structuredClone(doc);
    delete next.services!.p3;
    delete next.services!.p5;
    next.services!.p4!.equipment_ids = [];
    const found = reviewPlan(next);
    expect(found).toContainEqual(
      expect.objectContaining({
        level: "missing",
        ids: ["e2"],
        text: expect.stringContaining("La freidora no tiene gas ni electricidad."),
      }),
    );
    expect(found).toContainEqual(
      expect.objectContaining({
        level: "look",
        text: "El punto de extracción no sirve a ningún equipo.",
      }),
    );
    expect(found.filter((item) => item.level === "fix")).toEqual([]);
  });

  it("un plano sin instalaciones no recibe avisos de ellas", () => {
    const plain = structuredClone(doc);
    delete plain.services;
    delete plain.floor_levels;
    expect(reviewPlan(plain).filter((item) => /no tiene|no sirve/.test(item.text))).toEqual([]);
  });
});
