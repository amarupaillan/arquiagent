import type { Command, Resolved, View } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import { apply, type Doc, resolveCommand } from "../src/index.ts";
import { build, fixture, pt } from "./helpers.ts";

const PLAN: View = { kind: "plan", rotation_deg: 0 };
type SetPart = Omit<Extract<Command, { verb: "set_part" }>, "verb">;

/** Cocina de 5 × 4 m por dentro con una pieza más: `ex`. */
const kitchen = (label: string, extra: object = {}, at = pt(1200, 3650)): Doc =>
  build(
    [
      {
        op: "equipment.place",
        id: "ex",
        label,
        position: at,
        rotation: 180,
        footprint: { w: 1200, d: 700 },
        ...extra,
      },
    ],
    fixture("cocina-simple"),
  );
const middle = (label: string, extra: object = {}): Doc => kitchen(label, extra, pt(2500, 2200));

const resolve = (doc: Doc, fields: Omit<SetPart, "id">): Resolved =>
  resolveCommand(doc, { verb: "set_part", id: "ex", ...fields }, PLAN);
function run(doc: Doc, fields: Omit<SetPart, "id">): { doc: Doc; said: string; count: number } {
  const resolved = resolve(doc, fields);
  if (resolved.kind !== "ops") throw new Error(JSON.stringify(resolved));
  const result = apply(doc, resolved.ops);
  if (!result.ok) throw new Error(result.error.message);
  return { doc: result.value, said: resolved.said, count: resolved.ops.length };
}
const refused = (doc: Doc, fields: Omit<SetPart, "id">): string => {
  const resolved = resolve(doc, fields);
  if (resolved.kind !== "error") throw new Error(JSON.stringify(resolved));
  return resolved.message;
};

describe("sacarle las patas", () => {
  it("a un mesón contra el muro lo deja en voladizo", () => {
    const { doc, said } = run(kitchen("Mesón"), { part: "legs", on: false });
    expect(doc.equipment.ex?.build).toEqual({ stand: "wall" });
    expect(doc.equipment.ex?.position).toEqual(pt(1200, 3650));
    expect(said).toBe("Le saqué las patas al mesón: queda en voladizo, afirmado al muro.");
  });

  it("a un mesón suelto pregunta en qué se afirma, con dos salidas que sirven", () => {
    const doc = middle("Mesón");
    const resolved = resolve(doc, { part: "legs", on: false });
    if (resolved.kind !== "question") throw new Error(JSON.stringify(resolved));
    expect(resolved.text).toBe(
      "Sin patas, el mesón tiene que afirmarse en algo, y no está contra un muro. ¿Cómo lo dejo?",
    );
    expect(resolved.options.map((option) => option.label)).toEqual([
      "Llevarlo al muro más cercano, en voladizo",
      "Cerrado hasta el piso",
    ]);
    const [wall, base] = resolved.options.map((option) => {
      const done = resolveCommand(doc, option.command, PLAN);
      if (done.kind !== "ops") throw new Error(JSON.stringify(done));
      const result = apply(doc, done.ops);
      if (!result.ok) throw new Error(result.error.message);
      return result.value.equipment.ex;
    });
    expect(wall).toMatchObject({ build: { stand: "wall" }, attach: { to: { kind: "wall" } } });
    expect(base).toMatchObject({ build: { stand: "base" }, position: pt(2500, 2200) });
  });

  it("un equipo pesado no se cuelga: queda sobre un zócalo cerrado, y se dice", () => {
    const { doc, said } = run(kitchen("Freidora"), { part: "legs", on: false });
    expect(doc.equipment.ex?.build).toEqual({ stand: "base" });
    expect(said).toBe(
      "Le saqué las patas a la freidora: queda sobre un zócalo cerrado, porque es muy pesada para colgarla.",
    );
  });

  it("a un equipo pesado no se le puede pedir en voladizo", () => {
    expect(refused(kitchen("Freidora"), { part: "legs", on: false, hold: { kind: "wall" } })).toBe(
      "La freidora es muy pesada para colgarla de un muro.",
    );
  });

  it("lo que no tiene patas se dice", () => {
    expect(refused(kitchen("Carro bandejero"), { part: "legs", on: false })).toBe(
      "El carro bandejero se dibuja sin patas que sacar.",
    );
    expect(refused(kitchen("Mueble raro"), { part: "legs", on: false })).toBe(
      "No sé qué forma tiene el mueble raro, así que no puedo cambiarle las patas.",
    );
  });

  it("repetirlo no cambia nada", () => {
    const { doc } = run(kitchen("Mesón"), { part: "legs", on: false });
    expect(run(doc, { part: "legs", on: false })).toMatchObject({
      count: 0,
      said: "Ya está así: no cambié nada.",
    });
  });

  it("se le vuelven a poner, y no queda rastro", () => {
    const off = run(kitchen("Mesón"), { part: "legs", on: false }).doc;
    const { doc, said } = run(off, { part: "legs", on: true });
    expect(doc.equipment.ex).not.toHaveProperty("build");
    expect(said).toBe("Le puse patas al mesón.");
  });

  it("un producto de marca no se modifica: se ofrece una copia propia", () => {
    const doc = kitchen("Mesón Fagor MP-120", { catalog_id: "fagor-1" });
    const resolved = resolve(doc, { part: "legs", on: false });
    if (resolved.kind !== "question") throw new Error(JSON.stringify(resolved));
    expect(resolved.text).toBe(
      "«Mesón Fagor MP-120» es un producto de marca y no se modifica. ¿Hago una copia propia con ese cambio? Ya no sería el producto de la marca.",
    );
    expect(resolved.options).toHaveLength(1);
    const done = resolveCommand(doc, resolved.options[0]!.command, PLAN);
    if (done.kind !== "ops") throw new Error(JSON.stringify(done));
    const result = apply(doc, done.ops);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.equipment.ex).toMatchObject({
      label: "Mesón",
      provisional: true,
      build: { stand: "wall" },
      footprint: { w: 1200, d: 700 },
    });
    expect(result.value.equipment.ex).not.toHaveProperty("catalog_id");
  });
});

describe("repisa y respaldo", () => {
  it("le saca y le pone la repisa de abajo a un mesón", () => {
    const off = run(middle("Mesón"), { part: "shelf", on: false });
    expect(off.doc.equipment.ex?.build).toEqual({ shelf: false });
    expect(off.said).toBe("Le saqué la repisa de abajo al mesón.");
    const on = run(off.doc, { part: "shelf", on: true });
    expect(on.doc.equipment.ex).not.toHaveProperty("build");
    expect(on.said).toBe("Le puse una repisa abajo al mesón.");
  });

  it("sin patas no hay dónde apoyar la repisa", () => {
    const { doc } = run(kitchen("Mesón"), { part: "legs", on: false });
    expect(refused(doc, { part: "shelf", on: true })).toBe(
      "El mesón no tiene patas donde apoyar una repisa.",
    );
  });

  it("le pone y le saca el respaldo a un lavafondos", () => {
    const on = run(kitchen("Lavafondos 2 tazas"), { part: "splashback", on: true });
    expect(on.doc.equipment.ex?.build).toEqual({ splashback: true });
    expect(on.said).toBe("Le puse respaldo al lavafondos 2 tazas.");
    expect(run(on.doc, { part: "splashback", on: false }).doc.equipment.ex).not.toHaveProperty(
      "build",
    );
  });

  it("solo un mesón o un lavafondos llevan repisa y respaldo", () => {
    expect(refused(kitchen("Freidora"), { part: "shelf", on: false })).toBe(
      "Solo un mesón o un lavafondos llevan repisa abajo, no la freidora.",
    );
    expect(refused(kitchen("Freidora"), { part: "splashback", on: true })).toBe(
      "Solo un mesón o un lavafondos llevan respaldo, no la freidora.",
    );
  });

  it("un muro no tiene partes", () => {
    const command: Command = { verb: "set_part", id: "w1", part: "legs", on: false };
    expect(resolveCommand(kitchen("Mesón"), command, PLAN)).toEqual({
      kind: "error",
      message: "El muro no tiene patas, repisa ni respaldo que cambiar.",
    });
  });
});

describe("después de quitarle las patas", () => {
  const hanging = (): Doc => run(kitchen("Mesón"), { part: "legs", on: false }).doc;

  it("si se aleja del muro, se avisa que quedó en el aire", () => {
    const command: Command = { verb: "move_to", id: "ex", at: pt(2500, 2200) };
    const resolved = resolveCommand(hanging(), command, PLAN);
    expect(resolved).toMatchObject({ kind: "ops" });
    expect(resolved.kind === "ops" && resolved.said).toContain(
      "Ojo: el mesón va en voladizo y quedó lejos del muro.",
    );
  });

  it("si corre a lo largo del muro, no se avisa nada", () => {
    const command: Command = { verb: "move_by", id: "ex", direction: "right", mm: 300 };
    const resolved = resolveCommand(hanging(), command, PLAN);
    expect(resolved.kind === "ops" && resolved.said).not.toContain("Ojo");
  });

  it("cambiarlo por otro equipo le quita lo que era del anterior", () => {
    const command: Command = { verb: "replace", id: "ex", label: "Freidora" };
    const resolved = resolveCommand(hanging(), command, PLAN);
    if (resolved.kind !== "ops") throw new Error(JSON.stringify(resolved));
    const result = apply(hanging(), resolved.ops);
    expect(result.ok && result.value.equipment.ex).not.toHaveProperty("build");
  });
});
