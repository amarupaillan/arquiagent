import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const PACKAGES = new URL("../../", import.meta.url);

function sources(folder: URL): URL[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "node_modules") return [];
    const url = new URL(entry.isDirectory() ? `${entry.name}/` : entry.name, folder);
    return entry.isDirectory()
      ? sources(url)
      : /\.(ts|tsx|js|mjs|json)$/.test(entry.name)
        ? [url]
        : [];
  });
}

/** Sculta is GPL-3.0: our code runs it as another program and never becomes part of it. */
describe("Sculta stays outside", () => {
  it.each(["scene-core/", "scene-view/"])("%s neither imports it nor depends on it", (name) => {
    for (const file of sources(new URL(name, PACKAGES))) {
      if (file.pathname.endsWith("licence.test.ts")) continue;
      const text = readFileSync(file, "utf8");
      expect(text, file.pathname).not.toMatch(
        /(from|import|require)\s*\(?\s*["'][^"']*(sculta|forma)[^"']*(-3d|\.wasm|\.mjs)["']/i,
      );
      if (file.pathname.endsWith("package.json")) expect(text).not.toMatch(/sculta/i);
    }
  });
});
