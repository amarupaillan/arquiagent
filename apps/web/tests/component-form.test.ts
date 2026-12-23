import type { Command, PlanDoc } from "@arquiagent/plan-contract";
import { type FormNode, pieceForm, resolveCommand } from "@arquiagent/plan-core";
import { drawnNotes, pieceParts, planSolids } from "@arquiagent/scene-core";
import { describe, expect, it } from "vitest";

import { runCommands } from "../lib/plans/run-command";
import { kitchen, PLAN_VIEW } from "./understand/fixture";

const LABELS = [
  ...["Mesón", "Lavafondos dos tazas", "Lavamanos", "Estantería", "Repisa mural", "Campana"],
  ...[
    "Cocina 6 quemadores",
    "Freidora",
    "Plancha",
    "Refrigerador",
    "Mesón refrigerado",
    "Basurero",
  ],
  ...["Carro bandejero", "Horno combinado", "Lavavajillas", "Vitrina", "Baño maría", "Batidora"],
];
const SIZES = [
  { footprint: { w: 1200, d: 700 }, height: 900 },
  { footprint: { w: 250, d: 300 }, height: 300 },
  { footprint: { w: 3000, d: 900 }, height: 1900 },
];
const BUILDS = [undefined, { stand: "base" }, { splashback: true }, { shelf: false }] as const;

const withPiece = (change: object): PlanDoc => {
  const doc = kitchen();
  doc.equipment = {};
  doc.equipment.ex = {
    ...{ id: "ex", label: "x", footprint: { w: 1, d: 1 }, position: { x: 1700, y: 1200 } },
    ...{ rotation: 0, provisional: true, ...change },
  };
  return doc;
};
const run = (doc: PlanDoc, command: Command): PlanDoc | string => {
  const ran = runCommands(doc, [command], PLAN_VIEW, resolveCommand);
  return ran.kind === "ops" ? ran.doc : JSON.stringify(ran);
};
const flat = (nodes: readonly FormNode[]): FormNode[] =>
  nodes.flatMap((node) => [node, ...flat(node.children)]);
const nodesOf = (doc: PlanDoc, id = "ex"): FormNode[] =>
  flat(pieceForm(doc, id, pieceParts(doc, id))!.nodes);
const nodeAt = (doc: PlanDoc, id: string): FormNode | undefined =>
  nodesOf(doc).find((node) => node.id === id);
const next = (doc: PlanDoc, command: Command): PlanDoc => {
  const after = run(doc, command);
  if (typeof after === "string") throw new Error(after);
  return after;
};

/** De qué x a qué x va lo dibujado. */
function spanX(shape: unknown): [number, number] {
  const all: number[] = [];
  JSON.stringify(shape, (key, value: unknown) => {
    if (key === "x" && typeof value === "number") all.push(value);
    return value;
  });
  return [Math.min(...all), Math.max(...all)];
}

describe("la ficha cumple lo que ofrece, en todos los equipos", () => {
  const cases = LABELS.flatMap((label) =>
    SIZES.flatMap((size) =>
      BUILDS.map((build) => ({ label, ...size, ...(build ? { build } : {}) })),
    ),
  );

  it("cada casilla se marca y se desmarca, y sigue ahí", () => {
    const wrong: string[] = [];
    for (const piece of cases) {
      const doc = withPiece(piece);
      for (const node of nodesOf(doc)) {
        const { toggle } = node;
        if (!toggle) continue;
        const name = `${piece.label} ${piece.height} ${JSON.stringify(piece.build)} ${node.id}`;
        const once = run(doc, toggle(!node.on));
        if (typeof once === "string") wrong.push(`${name}: ${once}`);
        else {
          const seen = nodeAt(once, node.id);
          if (seen?.on !== !node.on) wrong.push(`${name}: quedó ${seen?.on}`);
          else {
            const twice = run(once, seen.toggle!(node.on));
            const back = typeof twice === "string" ? twice : nodeAt(twice, node.id)?.on;
            if (back !== node.on) wrong.push(`${name}: no vuelve (${back})`);
          }
        }
      }
    }
    expect(wrong).toEqual([]);
  }, 30_000);

  it("lo que se agrega cabe en la pieza, y el segundo no tapa al primero", () => {
    const wrong: string[] = [];
    for (const piece of cases) {
      let doc = withPiece(piece);
      for (const { id } of nodesOf(doc).filter((node) => node.add)) {
        for (let i = 0; i < 2; i += 1) doc = next(doc, nodeAt(doc, id)!.add!.command);
        const at = pieceParts(doc, "ex").filter((part) => part.group === id);
        const name = `${piece.label} ${piece.height} ${id}`;
        if (at.some(({ z, h }) => z < -1 || z + h > piece.height + 120))
          wrong.push(`${name}: alto`);
        const xs = planSolids(doc)
          .solids.filter((s) => s.entity === "ex" && s.part?.startsWith(`${id}_`))
          .map((s) => spanX(s.shape));
        if (
          xs.some(
            ([a, b]) =>
              a < 1700 - piece.footprint.w / 2 - 1 || b > 1700 + piece.footprint.w / 2 + 1,
          )
        )
          wrong.push(`${name}: ancho`);
        if (id !== "notch" && xs[0]?.[0] === xs[1]?.[0]) wrong.push(`${name}: uno encima del otro`);
        // En un mesón de 25 cm no caben dos.
        if (id === "notch" && piece.footprint.w > 500)
          wrong.push(...drawnNotes(doc, "ex").map((note) => `${name}: ${note}`));
      }
    }
    expect(wrong).toEqual([]);
  }, 30_000);
});

describe("cantidades y partes sacadas", () => {
  const shelving = () => withPiece({ label: "Estantería", ...SIZES[2] });
  const levels = (doc: PlanDoc) => nodeAt(doc, "shelf")!;
  const count = (doc: PlanDoc) => {
    const field = levels(doc).fields.find(({ key }) => key === "count");
    if (field?.kind !== "count") throw new Error("sin cantidad");
    return field;
  };

  it("un nivel sacado sigue en la lista, y pedir una cantidad los deja todos a la vista", () => {
    let doc = next(shelving(), count(shelving()).change(4));
    doc = next(doc, nodeAt(doc, "shelf_2")!.toggle!(false));
    expect(nodeAt(doc, "shelf_2")?.on).toBe(false);
    expect(nodeAt(doc, "shelf_3")?.name).not.toMatch(/arriba/);
    expect(count(doc).value).toBe(4);
    const six = next(doc, count(doc).change(6));
    expect(pieceParts(six, "ex").filter((p) => p.group === "shelf" && !p.hidden)).toHaveLength(6);
    expect(nodeAt(next(doc, nodeAt(doc, "shelf_2")!.toggle!(true)), "shelf_2")?.on).toBe(true);
  });

  it("si el asistente las dejó en cero, la casilla las devuelve", () => {
    const none = next(shelving(), {
      verb: "set_component",
      id: "ex",
      changes: [{ part: "shelf", count: 0 }],
    });
    expect(levels(none).on).toBe(false);
    expect(levels(next(none, levels(none).toggle!(true))).on).toBe(true);
  });

  it("las tazas no tienen casilla de grupo: sacadas las dos, se pueden volver a poner", () => {
    let doc = withPiece({ label: "Lavafondos dos tazas", ...SIZES[0] });
    for (const id of ["bowl_1", "bowl_2"]) doc = next(doc, nodeAt(doc, id)!.toggle!(false));
    expect(levels).toBeDefined();
    expect(nodeAt(doc, "bowl")?.on).toBe(true);
    expect(nodeAt(next(doc, nodeAt(doc, "bowl_1")!.toggle!(true)), "bowl_1")?.on).toBe(true);
  });

  it("el material del grupo se muestra como heredado", () => {
    const wood = next(shelving(), {
      verb: "set_component",
      id: "ex",
      changes: [{ part: "shelf", material: "granito_negro" }],
    });
    const field = nodeAt(wood, "shelf_1")!.fields.find(({ key }) => key === "material");
    expect(field).toMatchObject({ value: null, inherited: "granito_negro" });
  });
});

describe("no se guarda lo que no se dibuja ni lo que no corresponde", () => {
  it("toda de acero no pinta las perillas ni los quemadores", () => {
    const doc = next(withPiece({ label: "Cocina 6 quemadores", ...SIZES[0] }), {
      verb: "set_component",
      id: "ex",
      changes: [],
      material: "granito_negro",
    });
    const solids = planSolids(doc).solids.filter((s) => s.entity === "ex");
    for (const solid of solids) {
      const detail = ["glass", "rubber", "burner"].includes(solid.look);
      expect(solid.material, solid.id).toBe(detail ? undefined : "granito_negro");
    }
    expect(solids.some((s) => s.look === "burner")).toBe(true);
  });

  it("un nicho, una rejilla o un muro sin construcción se rechazan", () => {
    const cut = { kind: "box", cut: true, x: { at: "center", size: 100 } } as const;
    const shape = { ...cut, y: { at: "end", size: 50 }, z: { at: "center", size: 100 } } as const;
    for (const change of [
      { part: "nicho", shape },
      { part: "core", surface: { kind: "grid" } as const },
      { part: "core", hidden: true },
    ]) {
      const result = run(kitchen(), { verb: "set_component", id: "w5", changes: [change] });
      expect(typeof result, JSON.stringify(change)).toBe("string");
    }
  });

  it("un producto de marca no cambia de forma por una orden directa, pero sí de lugar", () => {
    const doc = withPiece({ label: "Mesón Fagor", ...SIZES[0], catalog_id: "f1" });
    const raw = (patch: object) =>
      run(doc, { verb: "raw", ops: [{ op: "equipment.set", id: "ex", patch }] } as Command);
    expect(raw({ component: { material: "cobre", parts: {} } })).toMatch(/producto de marca/);
    expect(raw({ footprint: { w: 900, d: 500 } })).toMatch(/producto de marca/);
    expect(raw({ base_z: 50 })).toBeTypeOf("object");
    expect(raw({ catalog_id: null, footprint: { w: 900, d: 500 } })).toBeTypeOf("object");
  });
});
