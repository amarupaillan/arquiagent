import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { emptyDoc } from "@arquiagent/plan-core";
import { describe, expect, it } from "vitest";

import { docOrEmpty, readDoc } from "../lib/plans/doc";
import { PlanError } from "../lib/plans/errors";

const fixture = (name: string): unknown =>
  JSON.parse(
    readFileSync(
      resolve(import.meta.dirname, "../../../packages/plan-contract/fixtures", name),
      "utf8",
    ),
  );
const errorOf = (raw: unknown): PlanError => {
  try {
    readDoc(raw);
  } catch (error) {
    if (error instanceof PlanError) return error;
  }
  throw new Error("no avisó");
};

describe("plano guardado", () => {
  it("lee la versión 2 tal cual, con alturas y recintos", () => {
    const raw = fixture("cocina-en-l.json");
    expect(readDoc(raw)).toEqual(raw);
  });

  it("lee la versión 1 y conserva todo lo suyo", () => {
    const wall = {
      id: "w1",
      a: { x: 0, y: 0 },
      b: { x: 3000, y: 0 },
      thickness: 150,
      kind: "existing",
    };
    const v1 = { ...emptyDoc(), walls: { w1: wall }, seq: { w: 1 } };
    expect(readDoc(v1)).toMatchObject(v1);
  });

  it("sin versión guardada, el plano está en blanco", () => {
    expect(docOrEmpty(undefined)).toEqual(emptyDoc());
  });

  it.each([
    ["de una versión más nueva", { version: 99, walls: {} }, "PLAN_NEWER"],
    ["dañado", { version: 2, walls: { w1: { id: "w1" } } }, "PLAN_UNREADABLE"],
    ["nulo", null, "PLAN_UNREADABLE"],
  ])("uno %s avisa y nunca se ve en blanco", (_what, raw, code) => {
    const error = errorOf(raw);
    expect(error.code).toBe(code);
    expect(error.message).toMatch(/guardado/);
    expect(error.message).toMatch(/Amaru/);
  });
});
