import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ModelReport } from "../../src/engine/build.ts";
import { readParts } from "../../src/engine/glb.ts";
import { NO_SCULTA } from "./samples.ts";

const path = (relative: string) => new URL(relative, import.meta.url).pathname;
const CLI = path("../../src/cli.ts");
const fixture = (name: string) => path(`../../../plan-contract/fixtures/${name}.json`);

// The solids come from another part of the work. Until it is merged, the program cannot start.
const NO_SOLIDS = !existsSync(path("../../src/solids.ts"));
if (NO_SOLIDS) console.warn("Skipping the command line tests: src/solids.ts is not merged yet.");

const cli = (args: string[], env: NodeJS.ProcessEnv = process.env) =>
  spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", env });
const folder = () => mkdtempSync(join(tmpdir(), "cli-test-"));

describe.skipIf(NO_SOLIDS)("command line", () => {
  it.skipIf(NO_SCULTA).each(["cocina-simple", "cocina-en-l", "comedor-boveda"])(
    "builds %s",
    (name) => {
      const out = join(folder(), "nueva");
      const run = cli(["build", fixture(name), "--out", out]);
      expect(run.stderr).toBe("");
      expect(run.status).toBe(0);
      const report = JSON.parse(readFileSync(join(out, "report.json"), "utf8")) as ModelReport;
      expect(report.fallbacks).toEqual([]);
      const parts = readParts(readFileSync(join(out, "model.glb")));
      expect(parts.map((p) => p.name).sort()).toEqual(report.solids.map((s) => s.id).sort());
      expect(existsSync(join(out, "preview.png"))).toBe(true);
    },
  );

  it.each([
    [[], 2, /Uso:/],
    [["build", fixture("cocina-simple")], 2, /--out/],
    [["build", fixture("cocina-simple"), "--out", "x", "--phase", "ayer"], 2, /vista/],
    [["build", fixture("cocina-simple"), "--out", "x", "--formats", "exe"], 2, /formatos/],
    [["build", "/no/existe.json", "--out", "x"], 1, /No se pudo leer/],
  ])("explains %j in Spanish", (args, status, message) => {
    const run = cli(args);
    expect(run.status).toBe(status);
    expect(run.stderr).toMatch(message);
  });

  it("refuses a plan that is not valid, and one from the future", () => {
    const file = join(folder(), "plan.json");
    writeFileSync(file, "[]");
    expect(cli(["build", file, "--out", folder()])).toMatchObject({
      status: 1,
      stderr: expect.stringMatching(/no es válido/) as string,
    });
    writeFileSync(file, `{"version": 9999}`);
    expect(cli(["build", file, "--out", folder()]).stderr).toMatch(/más nueva/);
  });

  it("says that the engine is missing", () => {
    const run = cli(["build", fixture("cocina-simple"), "--out", folder()], {
      ...process.env,
      SCULTA_BIN: "/no/existe",
    });
    expect(run.status).toBe(1);
    expect(run.stderr).toMatch(/SCULTA_BIN/);
  });
});
