import { readFileSync, writeFileSync } from "node:fs";

import { expect, it } from "vitest";

import { planSheet } from "../src/index.ts";
import { crowdedKitchen } from "./label-helpers.ts";

/**
 * Las pruebas de Python miden los textos del DXF sobre la lámina que de verdad arma `planSheet`.
 * Si cambia, se rehace con `UPDATE_FIXTURES=1 pnpm exec vitest run tests/sheet-fixture.test.ts`.
 */
const FILE = new URL(
  "../../../services/cad-worker/tests/contract/crowded_kitchen.sheet.json",
  import.meta.url,
);

it("la lámina que prueba cad-worker es la que arma plan-core", () => {
  const doc = crowdedKitchen();
  // Centésimas de mm: el último decimal del coseno cambia entre computadores.
  const rounded = JSON.stringify(
    { doc, sheet: planSheet(doc) },
    (_, value: unknown) => (typeof value === "number" ? Math.round(value * 100) / 100 : value),
    2,
  );
  if (process.env.UPDATE_FIXTURES === "1") writeFileSync(FILE, `${rounded}\n`);
  expect(JSON.parse(readFileSync(FILE, "utf8"))).toEqual(JSON.parse(rounded));
});
