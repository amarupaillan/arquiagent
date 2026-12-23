import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  isOf,
  RecognisedRoom,
  ScaleReference,
  ScanGeometry,
  type SurveyResultV2 as Result,
  SurveyResultV2,
} from "../src/index.ts";
import { schemas } from "../src/json-schema.ts";

const load = (path: string): unknown =>
  JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
const geometry = () => load("fixtures/geometry-l-kitchen.json") as ScanGeometry;
const result = () => load("fixtures/result-v2-l-kitchen.json") as Result;

/** Changes one thing in a good value; the schema has to refuse it. */
function refuses<T>(schema: { safeParse(v: unknown): { success: boolean } }, make: () => T) {
  return (_name: string, change: (value: T) => void) => {
    const value = make();
    expect(schema.safeParse(value).success).toBe(true);
    change(value);
    expect(schema.safeParse(value).success).toBe(false);
  };
}

describe("scan geometry", () => {
  it.each<[string, (g: ScanGeometry) => void]>([
    ["millimetres", (g) => Object.assign(g, { units: "mm" })],
    ["a repeated id", (g) => Object.assign(g.boxes[0]!, { id: "m1" })],
    ["a wall that skips a corner", (g) => Object.assign(g.walls[0]!, { to: "c3" })],
    ["a missing wall", (g) => void g.walls.pop()],
    ["an opening past its wall", (g) => Object.assign(g.openings[0]!, { offset: 3.6 })],
    ["an opening without a wall", (g) => Object.assign(g.openings[0]!, { wall: "m9" })],
    ["a mirrored room", (g) => g.corners.forEach((c) => Object.assign(c, { x: -c.x }))],
    ["a photo path", (g) => Object.assign(g.photos[0]!, { file: "../secret.jpg" })],
    ["a photo of nothing", (g) => Object.assign(g.photos[0]!, { sees: ["b9"] })],
    ["a turn that is not one", (g) => Object.assign(g.photos[0]!, { rotation: [1, 1, 0, 0] })],
    ["a box in no photo", (g) => Object.assign(g.boxes[0]!, { photos: ["f9"] })],
    ["a key nobody knows", (g) => Object.assign(g, { mm_per_unit: 1250 })],
  ])("refuses %s", refuses(ScanGeometry, geometry));
});

describe("survey result, version 2", () => {
  it.each<[string, (r: Result) => void]>([
    ["a camera size marked as measured", (r) => Object.assign(r.muros[0]!, { con: "laser" })],
    [
      "the same in a diagonal",
      (r) =>
        void r.diagonales.push({
          mm: 1,
          a: 0,
          b: 2,
          con: "laser",
          estimada: { error_mm: 1, referencia: null },
        }),
    ],
    ["an exact camera", (r) => Object.assign(r.muros[0]!.estimada!, { error_mm: 0 })],
    [
      "an unknown reference",
      (r) => Object.assign(r.equipos[0]!.ancho.estimada!, { referencia: "r9" }),
    ],
    [
      "a real scale backed by a usual size",
      (r) => Object.assign(r.escala.referencias[0]!, { tipo: "typical" }),
    ],
    [
      "a real scale backed by the ceiling",
      (r) => Object.assign(r.escala.referencias[0]!, { tipo: "ceiling" }),
    ],
    ["an installation without a wall", (r) => Object.assign(r.instalaciones[0]!, { muro: 6 })],
    ["a diagonal to nowhere", (r) => void r.diagonales.push({ mm: 1, a: 0, b: 6 })],
    ["a repeated id", (r) => Object.assign(r.instalaciones[0]!, { id: "b1" })],
    ["a missing scale", (r) => void delete (r as Partial<Result>).escala],
  ])("refuses %s", refuses(SurveyResultV2, result));
});

describe("scale reference", () => {
  const sheet = (): ScaleReference => ({
    id: "r1",
    kind: "spec_sheet",
    label: "el horno",
    a: { x: 0, y: 0, z: 0 },
    b: { x: 0.7, y: 0, z: 0 },
    real_mm: 900,
    real_error_mm: 3,
    scan_error: 0.004,
    source: { url: "https://example.com/ficha.pdf" },
    status: "active",
  });
  it.each<[string, (r: ScaleReference) => void]>([
    ["a sheet without its source", (r) => void delete r.source],
    ["one point twice", (r) => Object.assign(r, { b: r.a })],
    ["an exact tool", (r) => Object.assign(r, { real_error_mm: 0 })],
  ])("refuses %s", refuses(ScaleReference, sheet));
});

it("the JSON Schema files are up to date (pnpm export:schema)", () => {
  for (const [name, schema] of Object.entries(schemas())) {
    expect(load(`schema/${name}.schema.json`), name).toEqual(JSON.parse(JSON.stringify(schema)));
  }
});

describe("what the model recognised", () => {
  const guess = (mm: number) => ({ mm, estimada: { error_mm: 20, referencia: null } });
  const room = (): RecognisedRoom => {
    const { vanos, equipos, instalaciones } = result();
    return {
      version: 1,
      mm_per_unit: 1000,
      vanos: vanos.map((v) => ({
        ...v,
        desde: guess(v.desde.mm),
        ancho: guess(v.ancho.mm),
        alto: guess(v.alto.mm),
        antepecho: guess(v.antepecho.mm),
      })),
      equipos: equipos.map((e) => ({
        ...e,
        ancho: guess(e.ancho.mm),
        fondo: guess(e.fondo.mm),
        alto: guess(e.alto.mm),
        base: guess(e.base.mm),
        confirmado: false,
      })),
      instalaciones: instalaciones.map((i) => ({ ...i, altura: { mm: 0 } })),
      names: { b1: "el horno" },
      avisos: [],
    };
  };

  it.each<[string, (r: RecognisedRoom) => void]>([
    [
      "a size that somebody measured",
      (r) => Object.assign(r.equipos[0]!, { alto: { mm: 1, con: "laser" } }),
    ],
    [
      "a size with a reference",
      (r) =>
        Object.assign(r.vanos[0]!, {
          alto: { mm: 1, estimada: { error_mm: 1, referencia: "r1" } },
        }),
    ],
    ["something already confirmed", (r) => Object.assign(r.equipos[0]!, { confirmado: true })],
    ["no guess", (r) => Object.assign(r, { mm_per_unit: 0 })],
  ])("refuses %s", refuses(RecognisedRoom, room));

  it("knows its scan", () => {
    expect(isOf(room(), geometry())).toBe(true);
    expect(isOf({ ...room(), vanos: [] }, geometry())).toBe(false);
    expect(isOf({ ...room(), vanos: room().vanos.toReversed() }, geometry())).toBe(false);
    expect(isOf({ ...room(), names: { b9: "el horno" } }, geometry())).toBe(false);
  });
});
