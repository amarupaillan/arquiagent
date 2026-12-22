import type { Command, Hit, PlanDoc } from "@arquiagent/plan-contract";
import { apply, emptyDoc, resolveCommand } from "@arquiagent/plan-core";
import type { Equipment } from "@arquiagent/ops-schema";
import { describe, expect, it } from "vitest";

import { GENERIC } from "../../lib/library/kinds";
import { asksProduct, type Said, sayProduct } from "../../lib/library/say";
import type { Product } from "../../lib/library/types";
import { PLAN_VIEW, runCommands } from "../../lib/plans/run-command";

/** Recinto de 5 × 4 m con una cocina contra el muro de arriba. */
function room(): PlanDoc {
  const wall = (id: string, a: [number, number], b: [number, number]) =>
    ({
      op: "wall.add",
      id,
      a: { x: a[0], y: a[1] },
      b: { x: b[0], y: b[1] },
      thickness: 100,
      kind: "existing",
    }) as const;
  const built = apply(emptyDoc(), [
    wall("n", [0, 0], [5000, 0]),
    wall("e", [5000, 0], [5000, 4000]),
    wall("s", [5000, 4000], [0, 4000]),
    wall("w", [0, 4000], [0, 0]),
    {
      op: "equipment.place",
      id: "stove",
      label: "Cocina",
      position: { x: 2500, y: 450 },
      rotation: 0,
      footprint: { w: 900, d: 800 },
      height: 900,
      attach: { to: { kind: "wall", wall_id: "n" }, gap: 0 },
    },
  ]);
  if (!built.ok) throw new Error(built.error.message);
  return built.value;
}
const unox: Product = {
  ...GENERIC.find((item) => item.id === "base:combi_oven")!,
  id: "11111111-1111-4111-8111-111111111111",
  name: "XEVC-0711 Combi Oven",
  brand: "Unox",
  model: "XEVC-0711",
  dims: { w: 750, d: 783, h: 843 },
  generic: false,
};
let count = 0;
const say = (said: string, more: { products?: Product[]; hit?: Hit; doc?: PlanDoc } = {}) =>
  sayProduct({
    said,
    doc: more.doc ?? room(),
    view: PLAN_VIEW,
    hit: more.hit,
    products: more.products ?? [unox, ...GENERIC],
    newId: () => `e-${(count += 1)}`,
  });
const run = (commands: readonly Command[], doc = room()): Equipment => {
  const ran = runCommands(doc, commands, PLAN_VIEW, resolveCommand);
  if (ran.kind !== "ops") throw new Error(JSON.stringify(ran));
  const piece = Object.values(ran.doc.equipment).find((item) => item.id.startsWith("e-"));
  if (!piece) throw new Error("no puso nada");
  return piece;
};
const placed = (answer: Said | null): Equipment => {
  if (answer?.kind !== "commands") throw new Error(JSON.stringify(answer));
  return run(answer.commands);
};

describe("hablarle a la librería", () => {
  it("contra el muro que se nombra, de espalda", () => {
    const piece = placed(say("Pon un horno Unox contra el muro de la derecha."));
    expect(piece).toMatchObject({ catalog_id: unox.id, label: "Horno combi Unox XEVC-0711" });
    expect(piece.attach?.to).toEqual({ kind: "wall", wall_id: "e" });
    expect(piece.position.x).toBeCloseTo(4950 - 783 / 2, 0);
    expect(placed(say("agrégame otro horno en la pared del fondo")).attach?.to).toMatchObject({
      wall_id: "n",
    });
  });

  it("no lo deja encima de lo que ya está", () => {
    const { position } = placed(say("pon un horno en el muro de arriba"));
    expect(Math.abs(position.x - 2500)).toBeGreaterThanOrEqual((900 + 750) / 2 - 5);
  });

  it("donde tocó, si dijo acá", () => {
    const hit: Hit = { entity_id: "w", point: { x: 60, y: 2000, z: 0 } };
    expect(placed(say("pon un horno acá", { hit })).attach?.to).toMatchObject({ wall_id: "w" });
  });

  it("al lado de otra pieza, con las espaldas parejas", () => {
    const right = placed(say("pon un horno a la derecha de la cocina"));
    expect(right.position.x).toBeCloseTo(2500 + 450 + 375, 0);
    expect(right.position.y).toBeCloseTo(50 + 783 / 2, 0);
    expect(placed(say("pon un horno a la izquierda de la cocina")).position.x).toBeLessThan(2500);
    expect(placed(say("pon un horno al lado de la cocina")).position.x).not.toBe(2500);
  });

  it("junto a una pieza de costado pregunta si más arriba o más abajo", () => {
    const doc = room();
    const stove = doc.equipment.stove!;
    doc.equipment.stove = {
      ...stove,
      position: { x: 450, y: 2000 },
      rotation: 270,
      attach: { to: { kind: "wall", wall_id: "w" }, gap: 0 },
    };
    const answer = say("pon un horno a la derecha de la cocina", { doc });
    if (answer?.kind !== "question") throw new Error(JSON.stringify(answer));
    expect(answer.options.map((option) => option.label).sort()).toEqual([
      "Más abajo",
      "Más arriba",
    ]);
  });

  it("no confunde un horno con otro", () => {
    const doc = room();
    doc.equipment.stove = { ...doc.equipment.stove!, label: "Horno de convección" };
    expect(say("pon una freidora al lado del horno combi", { doc })).toBeNull();
    expect(say("pon una freidora al lado del horno", { doc })?.kind).toBe("commands");
  });

  it("una campana va encima de la cocina; un horno de piso, no", () => {
    const { position } = placed(say("agrega una campana sobre la cocina"));
    expect(position.x).toBe(2500);
    expect(say("pon un horno sobre la cocina")).toBeNull();
  });

  it("sin lugar, pregunta con respuestas que sirven de un toque", () => {
    for (const phrase of ["pon un horno unox", "pon un horno unox acá"]) {
      const answer = say(phrase);
      if (answer?.kind !== "question") throw new Error(JSON.stringify(answer));
      expect(answer.options.map((option) => option.label)).toEqual([
        "Contra el muro de arriba",
        "Contra el muro de abajo",
        "Contra el muro de la izquierda",
        "Contra el muro de la derecha",
      ]);
      for (const { command } of answer.options) expect(run([command]).label).toContain("Unox");
    }
  });

  it("si hay varios pregunta cuál, y lo guardado manda sobre lo genérico", () => {
    const answer = say("pon un horno en el muro de abajo", { products: [...GENERIC] });
    expect(answer).toMatchObject({
      kind: "question",
      text: "¿Cuál pongo?",
      options: [{ label: "Horno combi" }, { label: "Horno de convección" }],
    });
    expect(placed(say("pon un horno en el muro de abajo")).catalog_id).toBe(unox.id);
    expect(placed(say("pon un mesón en el muro de abajo")).label).toBe("Mesón");
  });

  it("sin medidas o sin espacio lo dice", () => {
    const blank = { ...unox, dims: null };
    expect(say("pon un horno unox", { products: [blank] })).toMatchObject({
      kind: "cannot",
      message: expect.stringContaining("Faltan sus medidas") as string,
    });
    const long = { ...unox, dims: { w: 4950, d: 700, h: 900 } };
    expect(say("pon un horno en el muro de la derecha", { products: [long] })?.kind).toBe("cannot");
  });

  it("lo que no entiende entero sigue su camino", () => {
    for (const phrase of [
      "pon la campana más a la derecha",
      "no pongas un horno acá",
      "pon un horno y una campana en el muro de arriba",
      "pon un horno Rational en el muro de arriba",
      "pon un horno a 50 del muro de la derecha",
      "agrega un muro acá",
      "agrega una puerta en el muro de la derecha",
      "pon un horno al lado de la freidora",
      "pon dos hornos",
      "corre el horno 50 a la derecha",
      "¿pongo un horno acá?",
      "pon un",
    ]) {
      expect(say(phrase), phrase).toBeNull();
    }
    expect(asksProduct("corre la campana 50")).toBe(false);
  });

  it("sin muros no se cae", () => {
    expect(say("pon un horno en el muro de arriba", { doc: emptyDoc() })?.kind).toBe("cannot");
    expect(say("pon un horno al medio", { doc: emptyDoc() })).toBeNull();
  });
});
