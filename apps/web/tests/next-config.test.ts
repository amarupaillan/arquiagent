import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { expect, it } from "vitest";

import config from "../next.config.mjs";

it("un corte de red no reemplaza el plano por la página de error del navegador", () => {
  expect(config(PHASE_PRODUCTION_BUILD).experimental?.useOffline).toBe(true);
});
