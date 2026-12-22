import { readPlan } from "@arquiagent/plan-contract";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const load = (name: string): unknown =>
  JSON.parse(
    readFileSync(new URL(`../../plan-contract/fixtures/${name}.json`, import.meta.url), "utf8"),
  );

describe("contract", () => {
  it.each(["cocina-simple", "cocina-en-l", "comedor-boveda"])("reads the fixture %s", (name) => {
    expect(readPlan(load(name)).ok).toBe(true);
  });
});
