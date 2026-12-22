import { type Doc, planDrawing } from "@arquiagent/plan-core";
import { describe, expect, it } from "vitest";

import { distanceText } from "../components/plan/format";
import { hitsAt, selectAt } from "../components/plan/hit";
import { press, readMeasure } from "../components/plan/measure-input";
import { describePiece, isAssumed, piecesOf } from "../components/plan/pieces";
import { overlap, placeBeside, shapeFor } from "../components/plan/placement";
import { shortcutOf } from "../components/plan/shortcuts";
import corner from "../../../packages/plan-contract/fixtures/cocina-en-l.json";
import { kitchen } from "./stub-resolve";

const L = corner as unknown as Doc;
const piecesFor = (doc: Doc) => piecesOf(doc, planDrawing(doc));

describe("elegir con un toque", () => {
  const pieces = piecesFor(kitchen());
  // Como se ve la cocina en el iPad vertical.
  const scale = 0.12;

  it("la campana va antes que la cocina que tiene debajo, y otro toque pasa a ella", () => {
    const at = { x: 4000, y: 400 };
    expect(hitsAt(pieces, at, scale)).toEqual(["e3", "e2"]);
    const first = selectAt(pieces, at, scale, null);
    const second = selectAt(pieces, at, scale, { at, selected: first });
    const third = selectAt(pieces, at, scale, { at, selected: second });
    expect([first, second, third]).toEqual(["e3", "e2", "e3"]);
  });
  it("un vano se elige antes que su muro", () => {
    expect(hitsAt(pieces, { x: 1050, y: 3875 }, scale)).toEqual(["p1", "w3"]);
  });
  it("un muro delgado se alcanza a 24 px, no más", () => {
    const from = (px: number) => ({ x: 3000, y: 3800 - px / scale });
    expect(hitsAt(pieces, from(20), scale)).toEqual(["w3"]);
    expect(hitsAt(pieces, from(30), scale)).toEqual([]);
  });
  it("tocar el vacío suelta lo elegido", () => {
    const at = { x: 3000, y: 2000 };
    expect(selectAt(pieces, at, scale, { at: { x: 1300, y: 350 }, selected: "e1" })).toBeNull();
  });
  it("un toque en otro lugar no pasa a lo de abajo", () => {
    const last = { at: { x: 4000, y: 400 }, selected: "e3" };
    expect(selectAt(pieces, { x: 4350, y: 400 }, scale, last)).toBe("e3");
  });
  it("en un plano con recintos, el vacío es el recinto y tocarlo de nuevo lo suelta", () => {
    const rooms = piecesFor(L);
    const at = { x: 1700, y: 1500 };
    expect(selectAt(rooms, at, scale, null)).toBe("r1");
    expect(selectAt(rooms, at, scale, { at, selected: "r1" })).toBeNull();
    // Un mueble dentro del recinto le gana.
    const over = { x: 2200, y: 3400 };
    expect(selectAt(rooms, over, scale, null)).toBe("k1");
    // Y tocarlo otra vez no lo cambia por el recinto entero.
    expect(selectAt(rooms, over, scale, { at: over, selected: "k1" })).toBe("k1");
  });
});

describe("cómo se llama y cuánto mide una pieza", () => {
  it("nombra en palabras del oficio y sin ids", () => {
    const doc = L;
    expect(describePiece(doc, "e1")).toMatchObject({
      name: "Refrigerador 2 puertas",
      size: "1,40 × 0,80 m",
      state: "existing",
    });
    expect(describePiece(doc, "w5")).toMatchObject({ name: "Muro", size: "3,50 m de largo" });
    expect(describePiece(doc, "p1")).toMatchObject({ name: "Puerta", size: "0,90 m de ancho" });
    expect(describePiece(doc, "s1")).toMatchObject({ name: "Cenefa", size: "0,90 × 0,90 m" });
    expect(describePiece(doc, "k1")).toMatchObject({ name: "Pilar", size: "0,30 × 0,30 m" });
    expect(describePiece(doc, "r2")).toMatchObject({ name: "Bodega", size: "cielo a 2,50 m" });
    expect(describePiece(doc, "nada")).toBeNull();
  });
  it("marca lo supuesto, aunque la marca sea del grupo o de una parte", () => {
    const doc: Doc = {
      ...L,
      facts: {
        "e1.footprint": { source: "default", sure: "assumed" },
        "w1.thickness": { source: "sketch", sure: "read" },
      },
    };
    expect(isAssumed(doc, "e1", "footprint.w")).toBe(true);
    expect(isAssumed(doc, "e1", "footprint")).toBe(true);
    expect(isAssumed(doc, "e1", "height")).toBe(false);
    expect(isAssumed(doc, "w1", "thickness")).toBe(false);
    expect(describePiece(doc, "e1")?.assumed).toBe(true);
    expect(describePiece(doc, "w1")?.assumed).toBe(false);
  });
});

describe("medidas como las escribe la gente", () => {
  const mm = (text: string, current?: number) => readMeasure(text, { current })?.mm ?? null;

  it.each([
    ["1,20", 1200],
    ["1.20", 1200],
    ["120", 1200],
    ["0,9", 900],
    [",9", 900],
    ["1200", 1200],
    ["90 cm", 900],
    ["1,2 m", 1200],
    ["15mm", 15],
    ["2 metros", 2000],
  ])("%s son %i mm", (text, expected) => expect(mm(text)).toBe(expected));

  it("lo ambiguo se decide por lo que había", () => {
    expect(mm("3", 3500)).toBe(3000);
    expect(mm("5", 100)).toBe(50);
    expect(mm("12", 11_800)).toBe(12_000);
    expect(mm("12,5", 150)).toBe(125);
    expect(mm("12,5", 11_800)).toBe(12_500);
    // Correr 1,5: con decimales y menos de diez, siempre metros.
    expect(mm("1,5", 100)).toBe(1500);
  });
  it("la unidad elegida manda sobre la adivinada", () => {
    expect(readMeasure("120", { unit: "mm" })).toEqual({ mm: 120, unit: "mm" });
    expect(readMeasure("3", { current: 3500, unit: "cm" })?.mm).toBe(30);
  });
  it.each(["", "0", "hola", "1,2,3", "-5", "1 20"])("%j no es una medida", (text) =>
    expect(readMeasure(text)).toBeNull(),
  );
  it("el teclado no deja escribir cosas raras", () => {
    const type = (...keys: string[]) => keys.reduce(press, "");
    expect(type("1", ",", "2", "0")).toBe("1,20");
    expect(type(",", "5")).toBe("0,5");
    expect(type("1", ",", ",", "5")).toBe("1,5");
    expect(type("0", "5")).toBe("5");
    expect(type("1", "2", "back")).toBe("1");
    expect(type("1", "2", "3", "4", "5", "6")).toBe("12345");
  });
  it("dice las distancias como en obra", () => {
    expect([8, 100, 125, 1200].map(distanceText)).toEqual(["8 mm", "10 cm", "12,5 cm", "1,20 m"]);
  });
});

describe("dónde va la tarjeta de una pieza", () => {
  const card = { width: 500, height: 70 };
  const frame = { width: 800, height: 600 };
  const boxAt = (spot: { left: number; top: number }) => ({
    x0: spot.left,
    y0: spot.top,
    x1: spot.left + card.width,
    y1: spot.top + card.height,
  });

  it.each([
    ["al medio", { x0: 350, y0: 280, x1: 450, y1: 340 }],
    ["pegada arriba", { x0: 20, y0: 5, x1: 120, y1: 60 }],
    ["en la esquina de abajo", { x0: 700, y0: 540, x1: 795, y1: 595 }],
    ["un muro de lado a lado", { x0: 0, y0: 290, x1: 800, y1: 305 }],
    ["un muro de arriba a abajo", { x0: 20, y0: 0, x1: 35, y1: 600 }],
  ])("%s: no la tapa ni se sale", (_name, piece) => {
    const box = boxAt(placeBeside(piece, card, frame));
    expect(overlap(piece, box)).toBe(0);
    expect(box.x0 >= 0 && box.y0 >= 0 && box.x1 <= 800 && box.y1 <= 600).toBe(true);
  });
  it("si la pieza ocupa todo, igual queda dentro del marco", () => {
    const box = boxAt(placeBeside({ x0: 0, y0: 0, x1: 800, y1: 600 }, card, frame));
    expect(box.x0 >= 0 && box.y1 <= 600).toBe(true);
  });
});

describe("teclado alto o bajo, según dónde cabe", () => {
  // El plano en un iPad horizontal con la conversación abierta.
  const frame = { width: 796, height: 566 };

  it("una pieza contra el muro de arriba: bajo, para que quepa debajo", () => {
    expect(shapeFor({ x0: 340, y0: 100, x1: 484, y1: 178 }, frame)).toBe("low");
  });
  it("una pieza a un costado: alto, para que quepa al lado", () => {
    expect(shapeFor({ x0: 553, y0: 190, x1: 650, y1: 286 }, frame)).toBe("tall");
  });
  it("si no cabe de ninguna forma o cabe de las dos, alto", () => {
    expect(shapeFor({ x0: 0, y0: 0, x1: 796, y1: 566 }, frame)).toBe("tall");
    expect(shapeFor({ x0: 340, y0: 100, x1: 484, y1: 178 }, { width: 820, height: 900 })).toBe(
      "tall",
    );
  });
});

describe("teclado", () => {
  const key = (name: string, over = {}) => ({
    key: name,
    shiftKey: false,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    ...over,
  });
  const idle = { typing: false, onControl: false, selected: true, pending: true };

  it("las flechas corren 1 cm y con Mayús, 10", () => {
    expect(shortcutOf(key("ArrowLeft"), idle)).toEqual({
      kind: "nudge",
      direction: "left",
      mm: 10,
    });
    expect(shortcutOf(key("ArrowUp", { shiftKey: true }), idle)).toMatchObject({ mm: 100 });
    expect(shortcutOf(key("ArrowLeft"), { ...idle, selected: false })).toBeNull();
  });
  it("Enter acepta solo si hay algo propuesto y el foco no está en un botón", () => {
    expect(shortcutOf(key("Enter"), idle)).toEqual({ kind: "accept" });
    expect(shortcutOf(key("Enter"), { ...idle, onControl: true })).toBeNull();
    expect(shortcutOf(key("Enter"), { ...idle, pending: false })).toBeNull();
  });
  it("deshace con Cmd o Ctrl y Z, pero no con Mayús", () => {
    expect(shortcutOf(key("z", { metaKey: true }), idle)).toEqual({ kind: "undo" });
    expect(shortcutOf(key("z", { ctrlKey: true }), idle)).toEqual({ kind: "undo" });
    expect(shortcutOf(key("Z", { metaKey: true, shiftKey: true }), idle)).toBeNull();
  });
  it("mientras escribe, solo Escape es para el plano", () => {
    const typing = { ...idle, typing: true };
    for (const press of [key("Backspace"), key("Enter"), key("z", { metaKey: true })]) {
      expect(shortcutOf(press, typing)).toBeNull();
    }
    expect(shortcutOf(key("Escape"), typing)).toEqual({ kind: "escape" });
  });
  it("Supr borra lo elegido", () => {
    expect(shortcutOf(key("Delete"), idle)).toEqual({ kind: "delete" });
    expect(shortcutOf(key("Delete"), { ...idle, selected: false })).toBeNull();
  });
});
