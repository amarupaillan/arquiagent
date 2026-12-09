import { describe, expect, it } from "vitest";

import { type Doc, emptyDoc, render } from "../src/index.ts";
import { build, corridorDoc, pt } from "./helpers.ts";

const LAYER_ORDER = ["calco", "muros", "vanos", "cenefas", "equipos", "cotas", "notas"];

describe("render", () => {
  it("devuelve un SVG con viewBox", () => {
    const svg = render(corridorDoc());
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain("viewBox=");
    expect(svg.trimEnd().endsWith("</svg>")).toBe(true);
  });

  it("es determinista: el mismo documento da el mismo texto", () => {
    expect(render(corridorDoc())).toBe(render(corridorDoc()));
  });

  it("dibuja las capas en el orden: calco, muros, vanos, cenefas, equipos, cotas, notas", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(3000, 0), thickness: 150 },
      { op: "opening.add", id: "o1", wall_id: "w1", offset: 500, width: 900, type: "door" },
      {
        op: "soffit.add",
        id: "s1",
        polygon: [pt(0, 200), pt(3000, 200), pt(3000, 400)],
        drop: 300,
      },
      { op: "equipment.place", id: "e1", label: "Horno", position: pt(1000, 800), rotation: 0 },
      {
        op: "dim.add",
        id: "d1",
        from: { kind: "wall_end", wall_id: "w1", end: "a" },
        to: { kind: "wall_end", wall_id: "w1", end: "b" },
      },
      { op: "note.add", id: "n1", position: pt(0, -600), text: "Nota" },
    ]);
    const svg = render(doc);
    const positions = LAYER_ORDER.map((name) => svg.indexOf(`<g id="${name}">`));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((x, y) => x - y)).toEqual(positions);
  });

  it("un muro demolish se dibuja con trazos (stroke-dasharray)", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(3000, 0), thickness: 150 },
      { op: "wall.mark_demolish", id: "w1" },
    ]);
    const svg = render(doc);
    expect(svg).toContain('class="muro muro-demoler"');
    expect(svg).toMatch(/muro-demoler[^>]*stroke-dasharray="120 80"/);
  });

  it("un muro existente y uno nuevo tienen relleno distinto", () => {
    const existing = render(
      build([
        { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(1000, 0), thickness: 150, kind: "existing" },
      ]),
    );
    const created = render(
      build([
        { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(1000, 0), thickness: 150, kind: "new" },
      ]),
    );
    expect(existing).not.toBe(created);
  });

  it("un equipo provisional se dibuja con trazos", () => {
    const doc = build([
      { op: "equipment.place", id: "e1", label: "Horno", position: pt(0, 0), rotation: 0 },
    ]);
    expect(render(doc)).toMatch(/equipo-provisional[^>]*stroke-dasharray/);
  });

  it("escapa el texto de notas y etiquetas", () => {
    const doc = build([{ op: "note.add", id: "n1", position: pt(0, 0), text: '<b>&"x"</b>' }]);
    const svg = render(doc);
    expect(svg).toContain("&lt;b&gt;&amp;&quot;x&quot;&lt;/b&gt;");
    expect(svg).not.toContain("<b>");
  });

  it("dibuja el calco de fondo dentro de su capa", () => {
    const doc = emptyDoc();
    doc.underlays.u1 = {
      id: "u1",
      kind: "image",
      url: "https://example.com/plano.png",
      transform: { translate: pt(0, 0), scale: 1, rotation: 0 },
      size: { w: 8000, h: 6000 },
      opacity: 0.4,
    };
    const svg = render(doc);
    expect(svg.indexOf("calco-image")).toBeGreaterThan(svg.indexOf('<g id="calco">'));
    expect(svg.indexOf("calco-image")).toBeLessThan(svg.indexOf('<g id="muros">'));
  });

  it("un documento vacío produce un SVG válido con capas vacías", () => {
    const svg = render(emptyDoc());
    expect(svg).toContain('<g id="muros"></g>');
  });

  it("los números usan dos decimales sin -0", () => {
    const doc: Doc = build([
      { op: "wall.add", id: "w1", a: pt(-0.001, 0), b: pt(1000.126, 0), thickness: 150 },
    ]);
    expect(render(doc)).not.toContain("-0,");
    expect(render(doc)).not.toMatch(/-0(?![.\d])/);
  });

  it("dibuja puertas, ventanas y pasos de forma distinta", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(4000, 0), thickness: 150 },
      { op: "opening.add", id: "o1", wall_id: "w1", offset: 0, width: 900, type: "door" },
      { op: "opening.add", id: "o2", wall_id: "w1", offset: 1500, width: 900, type: "window" },
      { op: "opening.add", id: "o3", wall_id: "w1", offset: 3000, width: 900, type: "pass" },
    ]);
    const svg = render(doc);
    expect(svg).toContain("vano-puerta-hoja");
    expect(svg).toContain("vano-ventana");
    expect(svg).toContain("vano-paso");
  });
});
