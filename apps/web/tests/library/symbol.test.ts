import { expect, it } from "vitest";

import { likelyView, pathOf, symbolOf, unitFor, type Views } from "../../lib/library/symbol";

const dims = { w: 800, d: 700, h: 900 };
const view = (w: number, d: number) => ({ w, d, lines: [[-w / 2, d / 2, w / 2, d / 2]] });
const views = (unit: number | null, ...all: Array<[number, number]>): Views => ({
  unit,
  views: all.map(([w, d]) => view(w, d)),
});

it("marca la vista de arriba solo si las medidas dejan una", () => {
  expect(likelyView(views(1, [800, 900], [700, 900], [810, 720]), dims)).toEqual({
    view: 2,
    turn: 0,
  });
  // Dibujada de lado.
  expect(likelyView(views(1, [700, 800], [2000, 900]), dims)).toEqual({ view: 0, turn: 1 });
  expect(likelyView(views(1, [800, 700], [790, 700]), dims)).toBeNull();
  expect(likelyView(views(1, [900, 900]), dims)).toBeNull();
});

it("encuentra la escala cuando el archivo no la dice, o la dice mal", () => {
  expect(unitFor(view(80, 70), null, 0, dims)).toBe(10);
  expect(unitFor(view(80, 70), 1, 0, dims)).toBe(10);
  expect(unitFor(view(31.5, 27.56), null, 0, dims)).toBe(25.4);
  expect(unitFor(view(0.8, 0.7), 1000, 0, dims)).toBe(1000);
  expect(unitFor(view(831, 700), 1, 0, dims)).toBeNull();
  expect(unitFor(view(80, 70), 1, 1, dims)).toBeNull();
});

it("gira hacia la derecha: lo de abajo queda a la izquierda", () => {
  const one = view(80, 70);
  expect(symbolOf(one, 10, 0)).toEqual({
    v: 1,
    w: 800,
    d: 700,
    lines: [[-400, 350, 400, 350]],
  });
  expect(symbolOf(one, 10, 1)).toMatchObject({ w: 700, d: 800, lines: [[-350, -400, -350, 400]] });
  expect(symbolOf(one, 10, 2)).toMatchObject({ w: 800, d: 700, lines: [[400, -350, -400, -350]] });
  expect(symbolOf(one, 10, 3)).toMatchObject({ w: 700, d: 800, lines: [[350, 400, 350, -400]] });
});

it("los trazos van como un camino de SVG", () => {
  expect(
    pathOf([
      [0, 0, 1, 2],
      [3, 4, 5, 6, 7, 8],
    ]),
  ).toBe("M0 0L1 2M3 4L5 6L7 8");
});
