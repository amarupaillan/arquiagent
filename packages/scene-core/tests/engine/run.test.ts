import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { locateSculta, runSculta } from "../../src/engine/run.ts";
import { fakeSculta } from "./samples.ts";

describe("runSculta", () => {
  it("says in Spanish that the engine is missing", () => {
    expect(() => locateSculta({ SCULTA_BIN: "/no/existe/sculta" }, [])).toThrow(
      /Sculta.*SCULTA_BIN/s,
    );
    expect(() => locateSculta({}, ["/no/existe/sculta.mjs"])).toThrow(/No se encontró/);
  });

  it("does not fall back in silence when SCULTA_BIN is wrong", () => {
    const good = fakeSculta("");
    expect(() => locateSculta({ SCULTA_BIN: "/no/existe" }, [good])).toThrow(/SCULTA_BIN/);
    expect(locateSculta({}, [good])).toBe(good);
  });

  it("stops an engine that hangs, with everything it started, and cleans up", async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "run-test-"));
    const bin = fakeSculta(`
      import { spawn } from "node:child_process";
      spawn("/bin/sleep", ["20"], { stdio: "inherit" });
      setInterval(() => {}, 1000);`);
    const start = Date.now();
    await expect(
      runSculta("", { bin, out: "scene.glb", timeoutMs: 400, tempRoot }),
    ).rejects.toThrow(/tardó más/);
    expect(Date.now() - start).toBeLessThan(5000);
    expect(readdirSync(tempRoot)).toEqual([]);
  });

  it("stops an engine that never stops talking", async () => {
    const bin = fakeSculta(`setInterval(() => process.stdout.write("x".repeat(1e6)), 1);`);
    await expect(
      runSculta("", { bin, out: "scene.glb", timeoutMs: 20_000, maxOutputBytes: 5e6 }),
    ).rejects.toThrow(/demasiado/);
  });

  it("passes neither the environment nor a shell, and cleans up after success", async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "run-test-"));
    process.env["SECRET_FOR_TEST"] = "hush";
    const bin = fakeSculta(`
      import { writeFileSync } from "node:fs";
      const args = process.argv.slice(2);
      writeFileSync(args[args.indexOf("--out") + 1], JSON.stringify({ args, env: process.env }));`);
    const { out } = await runSculta("x = 1", { bin, out: "scene.glb", tempRoot });
    const seen = JSON.parse(Buffer.from(out).toString()) as { args: string[]; env: object };
    expect(seen.args).toEqual(expect.arrayContaining(["eval", "--strict", "--scene"]));
    expect(seen.env).not.toHaveProperty("SECRET_FOR_TEST");
    expect(readdirSync(tempRoot)).toEqual([]);
    delete process.env["SECRET_FOR_TEST"];
  });

  it("fails when the engine says all is well but writes nothing", async () => {
    await expect(runSculta("", { bin: fakeSculta(""), out: "scene.glb" })).rejects.toThrow(
      /no escribió/,
    );
  });

  it("nothing in the package imports the engine (GPL-3)", () => {
    const root = new URL("../../src/", import.meta.url).pathname;
    const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) =>
      f.endsWith(".ts"),
    );
    expect(existsSync(root) && files.length).toBeGreaterThan(3);
    for (const file of files) {
      expect(readFileSync(join(root, file), "utf8")).not.toMatch(
        /(from|import\s*\(?|require\()\s*["'][^"']*sculta-3d|\.wasm/,
      );
    }
  });
});
