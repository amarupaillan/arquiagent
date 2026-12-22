import type { Command, View } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import { apply, type Doc, resolveCommand } from "../src/index.ts";
import { build, fixture, pt } from "./helpers.ts";

const PLAN: View = { kind: "plan", rotation_deg: 0 };
type MoveTo = Omit<Extract<Command, { verb: "move_to" }>, "verb">;
const to = (fields: MoveTo): Command => ({ verb: "move_to", ...fields });
/** Cocina de 5 × 4 m por dentro: lavaplatos arriba, cocina a la derecha con su campana. */
const kitchen = (): Doc => fixture("cocina-simple");

function run(doc: Doc, fields: MoveTo): { doc: Doc; said: string } {
  const resolved = resolveCommand(doc, to(fields), PLAN);
  if (resolved.kind !== "ops") throw new Error(JSON.stringify(resolved));
  const result = apply(doc, resolved.ops);
  if (!result.ok) throw new Error(result.error.message);
  return { doc: result.value, said: resolved.said };
}
const refused = (doc: Doc, fields: MoveTo): string => {
  const resolved = resolveCommand(doc, to(fields), PLAN);
  if (resolved.kind !== "error") throw new Error(JSON.stringify(resolved));
  return resolved.message;
};

describe("arrastrar un equipo", () => {
  it("lejos de los muros queda donde se soltó, al centímetro", () => {
    const { doc, said } = run(kitchen(), { id: "e1", at: pt(2503, 2298) });
    expect(doc.equipment.e1).toMatchObject({ position: pt(2500, 2300), rotation: 0 });
    expect(said).toBe("Moví el lavaplatos 1,95 m.");
  });

  it("cerca de un muro se apoya en él", () => {
    const { doc, said } = run(kitchen(), { id: "e1", at: pt(1500, 480) });
    expect(doc.equipment.e1).toMatchObject({
      position: pt(1500, 350),
      rotation: 0,
      attach: { to: { kind: "wall", wall_id: "w1" }, gap: 0 },
    });
    expect(said).toBe("Moví el lavaplatos: quedó contra el muro de arriba.");
  });

  it("contra otro muro gira para darle la espalda", () => {
    const { doc } = run(kitchen(), { id: "e1", at: pt(420, 2000) });
    expect(doc.equipment.e1).toMatchObject({ position: pt(350, 2000), rotation: -90 });
  });

  it("soltado encima del muro queda por dentro", () => {
    const { doc } = run(kitchen(), { id: "e1", at: pt(1500, -40) });
    expect(doc.equipment.e1?.position).toEqual(pt(1500, 350));
  });

  it("cerca de la esquina queda justo en ella", () => {
    const { doc } = run(kitchen(), { id: "e1", at: pt(770, 400) });
    expect(doc.equipment.e1?.position).toEqual(pt(700, 350));
  });

  it("cerca de otro equipo queda a su lado, sin separación", () => {
    const base = build(
      [
        {
          op: "equipment.place",
          id: "e9",
          label: "mesón",
          position: pt(4000, 3650),
          rotation: 180,
          footprint: { w: 1000, d: 700 },
        },
      ],
      kitchen(),
    );
    const { doc } = run(base, { id: "e1", at: pt(2760, 3600) });
    expect(doc.equipment.e1).toMatchObject({ position: pt(2800, 3650), rotation: 180 });
  });

  it("sin imán queda exacto donde se soltó, aunque el muro esté cerca", () => {
    const { doc } = run(kitchen(), { id: "e1", at: pt(1503, 482), magnet: false });
    expect(doc.equipment.e1).toMatchObject({ position: pt(1503, 482), rotation: 0 });
    expect(doc.equipment.e1?.attach).toBeUndefined();
  });

  it("al alejarlo de su muro deja de estar apoyado, y lleva su campana", () => {
    const { doc } = run(kitchen(), { id: "e2", at: pt(3000, 2000) });
    expect(doc.equipment.e2?.attach).toBeUndefined();
    expect(doc.equipment.e3?.position).toEqual(pt(2900, 2000));
  });

  it("corrida exacto a lo largo de su muro sigue apoyada en él", () => {
    const leaned = run(kitchen(), { id: "e1", at: pt(1500, 480) }).doc;
    const { doc } = run(leaned, { id: "e1", at: pt(1723, 350), magnet: false });
    expect(doc.equipment.e1).toMatchObject({
      position: pt(1723, 350),
      attach: { to: { kind: "wall", wall_id: "w1" }, gap: 0 },
    });
    const off = run(doc, { id: "e1", at: pt(1723, 351), magnet: false }).doc;
    expect(off.equipment.e1?.attach).toBeUndefined();
  });

  it("puesto en ángulo a mano, se apoya sin enderezarse", () => {
    const { doc } = run(kitchen(), { id: "e1", at: pt(2500, 900), rotation: 30 });
    expect(doc.equipment.e1?.rotation).toBe(30);
  });

  it("donde no cabe no lo deja, y dice con qué choca", () => {
    expect(refused(kitchen(), { id: "e1", at: pt(4100, 1500), magnet: false })).toContain(
      "chocaría con",
    );
  });

  it("en el mismo lugar no cambia nada", () => {
    const command = to({ id: "e1", at: pt(2500, 350), magnet: false });
    expect(resolveCommand(kitchen(), command, PLAN)).toMatchObject({ kind: "ops", ops: [] });
  });

  it("repetirlo desde el resultado da lo mismo: la pantalla y el servidor coinciden", () => {
    for (const at of [pt(420, 2000), pt(1500, 480), pt(2503, 2298)]) {
      const once = run(kitchen(), { id: "e1", at }).doc;
      const piece = once.equipment.e1!;
      const twice = run(once, { id: "e1", at: piece.position, rotation: piece.rotation }).doc;
      expect(twice.equipment.e1).toEqual(piece);
    }
  });
});

describe("arrastrar un muro", () => {
  it("corre de lado aunque la mano se vaya en diagonal, y lleva lo apoyado", () => {
    const { doc, said } = run(kitchen(), { id: "w2", at: pt(5377, 2600) });
    expect(doc.walls.w2).toMatchObject({ a: pt(5375, -75), b: pt(5375, 4075) });
    expect(doc.walls.w1?.b).toEqual(pt(5375, -75));
    expect(doc.equipment.e2?.position).toEqual(pt(4900, 1400));
    expect(said).toBe("Corrí el muro 30 cm.");
  });
});

describe("arrastrar una puerta o ventana", () => {
  it("corre por su muro", () => {
    const { doc } = run(kitchen(), { id: "v1", at: pt(1500, 900) });
    expect(doc.openings.v1).toMatchObject({ wall_id: "w1", offset: 825 });
  });

  it("no pasa de la esquina", () => {
    const { doc } = run(kitchen(), { id: "v1", at: pt(-900, 0) });
    expect(doc.openings.v1?.offset).toBe(75);
  });

  it("cerca del centro del muro queda al centro", () => {
    const base = run(kitchen(), { id: "v1", at: pt(1500, 0) }).doc;
    const { doc } = run(base, { id: "v1", at: pt(2540, 0) });
    expect(doc.openings.v1?.offset).toBe(1825);
  });
});
