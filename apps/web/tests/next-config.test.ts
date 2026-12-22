import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { expect, it } from "vitest";

it("un corte de red no reemplaza el plano por la página de error del navegador", async () => {
  const file: string = "../next.config.mjs";
  const { default: config } = (await import(file)) as { default: (phase: string) => NextConfig };
  expect(config(PHASE_PRODUCTION_BUILD).experimental?.useOffline).toBe(true);
});
