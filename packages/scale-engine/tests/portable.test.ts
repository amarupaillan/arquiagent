import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const src = new URL("../src/", import.meta.url);

it.each(readdirSync(src))("%s runs on the phone and has no clock, chance or network", (name) => {
  const code = readFileSync(new URL(name, src), "utf8");
  expect(code).not.toMatch(/node:|\bprocess\.|\bBuffer\b|\bDate\b|Math\.random|\bfetch\b|crypto/);
});
