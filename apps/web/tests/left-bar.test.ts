import type { Doc } from "@arquiagent/plan-core";
import { planDrawing } from "@arquiagent/plan-core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { planExtras } from "../components/plan/extras.ts";
import {
  hiddenIds,
  layeredDoc,
  layeredDrawing,
  layeredExtras,
  layerOf,
  LAYERS,
  NONE,
  toggled,
  touchedIds,
} from "../components/plan/left-bar/layers.ts";
import { LeftBar } from "../components/plan/left-bar/left-bar.tsx";
import { LayerList } from "../components/plan/left-bar/left-section.tsx";
import { kitchen } from "./understand/fixture.ts";

const doc = kitchen() as unknown as Doc;
const equipment = Object.keys(doc.equipment);
const only = (kind: "equipment" | "overhead") =>
  equipment.filter((id) => layerOf(doc, id) === kind);

describe("capas del dibujo", () => {
  it("sin nada escondido entrega el mismo plano, sin copiarlo", () => {
    const drawing = planDrawing(doc);
    const gone = hiddenIds(doc, NONE, []);
    expect(gone.size).toBe(0);
    expect(layeredDrawing(drawing, NONE, gone)).toBe(drawing);
    expect(layeredDoc(doc, gone)).toBe(doc);
  });

  it("cada capa esconde lo suyo y nada más", () => {
    const drawing = planDrawing(doc);
    const see = (layer: (typeof LAYERS)[number]["id"]) => {
      const hidden = toggled(NONE, layer);
      return layeredDrawing(drawing, hidden, hiddenIds(doc, hidden, []));
    };
    expect(only("equipment").length).toBeGreaterThan(0);
    expect(see("dims")).toMatchObject({ dims: [], equipment: drawing.equipment });
    expect(see("names").equipment.every((item) => item.label === "")).toBe(true);
    expect(see("names").notes).toEqual([]);
    expect(see("equipment").equipment.map((item) => item.id)).toEqual(only("overhead"));
    expect(see("overhead").soffits).toEqual([]);
    for (const { id } of LAYERS) {
      expect(see(id).walls).toBe(drawing.walls);
      expect(see(id).openings).toBe(drawing.openings);
    }
  });

  it("lo elegido y lo propuesto se ve siempre", () => {
    const hidden = toggled(NONE, "equipment");
    const [first] = only("equipment") as [string];
    expect(hiddenIds(doc, hidden, []).has(first)).toBe(true);
    expect(hiddenIds(doc, hidden, [first]).has(first)).toBe(false);
    const after = structuredClone(doc);
    delete after.equipment[first];
    expect(touchedIds(doc, after)).toEqual([first]);
  });

  it("no cambia el plano de verdad", () => {
    const before = structuredClone(doc);
    const hidden = toggled(toggled(NONE, "equipment"), "overhead");
    const left = layeredDoc(doc, hiddenIds(doc, hidden, []));
    expect(left.equipment).toEqual({});
    expect(left.walls).toBe(doc.walls);
    expect(doc).toEqual(before);
  });

  it("una viga va con lo colgado y un pilar no se esconde", () => {
    const built = structuredClone(doc);
    const section = { kind: "rect", w: 200, d: 200 } as const;
    built.elements.k1 = { id: "k1", type: "beam", path: [], section } as never;
    built.elements.k2 = { id: "k2", type: "column", path: [], section } as never;
    expect(layerOf(built, "k1")).toBe("overhead");
    expect(layerOf(built, "k2")).toBeNull();
    const drawing = planDrawing(doc);
    const hidden = toggled(NONE, "names");
    expect(layeredExtras(planExtras(doc, drawing), hidden, new Set()).rooms).toEqual([]);
  });
});

describe("la barra", () => {
  const bar = (more: object = {}) =>
    renderToStaticMarkup(
      createElement(LeftBar, {
        pencil: { on: false, disabled: false, set: () => undefined },
        magnet: { on: true, set: () => undefined },
        library: { disabled: false },
        layers: { hidden: 0 },
        section: null,
        onSection: () => undefined,
        onFold: () => undefined,
        ...more,
      }),
    );

  it("cada botón dice su nombre y ninguno cambia de lugar al apagarse", () => {
    const names = (html: string) =>
      [...html.matchAll(/<\/svg>(?:<\/span>)?([^<]+)<\/button>/g)].map((m) => m[1]);
    const all = ["Lápiz", "Preciso", "Equipos", "Capas", "Piezas", "Recoger"];
    expect(names(bar())).toEqual(all);
    const off = bar({ pencil: null, magnet: null, library: null, layers: null });
    expect(names(off)).toEqual(all);
    expect(off.match(/disabled=""/g)).toHaveLength(4);
  });

  it("avisa que hay capas sin mostrar", () => {
    expect(bar({ layers: { hidden: 2 } })).toContain("Capas, 2 sin mostrar");
  });

  it("quien solo mira no la puede recoger: no tendría cómo traerla de vuelta", () => {
    expect(bar({ onFold: null })).not.toContain("Recoger");
  });

  it("en la maqueta solo ofrece las capas que ella tiene", () => {
    const list = (scene: boolean) =>
      renderToStaticMarkup(
        createElement(LayerList, {
          hidden: NONE,
          scene,
          onToggle: () => undefined,
          onAll: () => undefined,
        }),
      );
    expect(list(false).match(/role="switch"/g)).toHaveLength(4);
    expect(list(true).match(/role="switch"/g)).toHaveLength(2);
  });
});
