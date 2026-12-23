import { describe, expect, it } from "vitest";

import { componentTalk, justOk } from "../../lib/understand/component-talk.ts";
import { kitchen } from "./fixture.ts";

const doc = kitchen();
const ids = (said: string, selected: string[] = [], before: string[] = []) =>
  componentTalk({
    said,
    doc,
    selected,
    recent: before.length > 0 ? [{ said: "x", answer: "y", ids: before }] : [],
  })?.ids ?? null;

describe("¿habla de cómo está hecha una pieza?", () => {
  it.each([
    ["el mesón con repisa de rejilla", ["e2"]],
    ["la campana con cuatro filtros", ["e3"]],
    ["ponle respaldo al mesón", ["e2"]],
  ])("«%s»", (said, found) => expect(ids(said)).toEqual(found));

  it("de la elegida, sin nombrarla", () => {
    expect(ids("de cobre", ["e3"])).toEqual(["e3"]);
    expect(ids("la primera de vidrio y la otra lisa", ["e2"])).toEqual(["e2"]);
  });

  it("de la que se venía conversando", () => {
    expect(ids("no, la segunda", [], ["e2"])).toEqual(["e2"]);
    expect(ids("no, la segunda")).toBeNull();
  });

  it.each([
    "corre el mesón 50 a la derecha",
    "pon el piso de madera",
    "agrega un muro a 1,50 del de la derecha",
    "los muros de vidrio",
    "renderiza",
  ])("«%s» no", (said) => expect(ids(said, ["e2"])).toBeNull());

  it("una altura desde el piso sí es de la pieza", () => {
    expect(ids("la repisa a 20 cm del piso", ["e2"])).toEqual(["e2"]);
  });
});

it("«ok» no pide nada nuevo", () => {
  expect(["Ok", "dale", "Está bien."].every(justOk)).toBe(true);
  expect(["ok, pero de cobre", "la segunda"].some(justOk)).toBe(false);
});
