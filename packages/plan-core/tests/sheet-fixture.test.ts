import { readFileSync, writeFileSync } from "node:fs";

import { expect, it } from "vitest";

import { planSheet } from "../src/index.ts";
import { installedKitchen } from "./installed-kitchen.ts";
import { crowdedKitchen } from "./label-helpers.ts";

/**
 * Las pruebas de Python miden los textos del DXF sobre la lámina que de verdad arma `planSheet`.
 * Si cambia, se rehace con `UPDATE_FIXTURES=1 pnpm exec vitest run tests/sheet-fixture.test.ts`.
 */
const SHEETS = { crowded_kitchen: crowdedKitchen, installed_kitchen: installedKitchen };

it.each(Object.entries(SHEETS))("cad-worker prueba con la lámina de verdad: %s", (name, plan) => {
  const file = new URL(
    `../../../services/cad-worker/tests/contract/${name}.sheet.json`,
    import.meta.url,
  );
  const doc = plan();
  // Centésimas de mm: el último decimal del coseno cambia entre computadores.
  const rounded = JSON.stringify(
    { doc, sheet: planSheet(doc) },
    (_, value: unknown) => (typeof value === "number" ? Math.round(value * 100) / 100 : value),
    2,
  );
  if (process.env.UPDATE_FIXTURES === "1") writeFileSync(file, `${rounded}\n`);
  expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(JSON.parse(rounded));
});
