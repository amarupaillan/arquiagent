import type { ObjectRequest } from "@arquiagent/ai-adapter";
import { AiError } from "@arquiagent/ai-adapter";
import { beforeEach, expect, it, vi } from "vitest";

import { DailyLimitError } from "../../lib/costs/shared";
import { proposeNames } from "../../lib/imports/names";

vi.mock("server-only", () => ({}));
beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

const items = [
  { id: "e7", clues: ["REFR 2P"], w: 1200, d: 700, room: "COCINA" },
  { id: "e9", clues: ["B-12"], w: 600, d: 600, room: null },
];
const answering = (reply: () => unknown) => {
  const asked: ObjectRequest[] = [];
  return {
    asked,
    config: {
      model: "modelo",
      ai: {
        generateObject: async (request: ObjectRequest) => {
          asked.push(request);
          return { output: reply() };
        },
      },
    },
  };
};

it("manda solo textos y medidas, y devuelve cada nombre a su equipo", async () => {
  const { asked, config } = answering(() => ({
    names: [
      { n: 2, name: null },
      { n: 1, name: " Refrigerador 2 puertas " },
      { n: 9, name: "Uno que nadie pidió" },
    ],
  }));
  expect(await proposeNames({ items }, config)).toEqual([
    { id: "e7", name: "Refrigerador 2 puertas" },
    { id: "e9", name: null },
  ]);
  expect(JSON.parse(asked[0]!.prompt)).toEqual([
    { n: 1, textos: ["REFR 2P"], ancho_cm: 120, fondo_cm: 70, recinto: "COCINA" },
    { n: 2, textos: ["B-12"], ancho_cm: 60, fondo_cm: 60, recinto: null },
  ]);
  expect(asked[0]!.image).toBeUndefined();
});

it("lo que la IA no contesta, o contesta vacío, queda sin nombre", async () => {
  const { config } = answering(() => ({ names: [{ n: 1, name: "" }] }));
  expect(await proposeNames({ items }, config)).toEqual([
    { id: "e7", name: null },
    { id: "e9", name: null },
  ]);
});

it("las fallas se dicen en simple y el tope del día, tal cual", async () => {
  const failing = (error: Error) =>
    proposeNames(
      { items },
      answering(() => {
        throw error;
      }).config,
    );
  await expect(failing(new AiError("UPSTREAM", "x"))).rejects.toMatchObject({ status: 502 });
  await expect(failing(new DailyLimitError())).rejects.toMatchObject({ status: 429 });
  await expect(
    proposeNames({ items }, answering(() => ({ otra: 1 })).config),
  ).rejects.toMatchObject({ status: 502 });
  await expect(proposeNames({ items }, null)).rejects.toMatchObject({ status: 503 });
});
