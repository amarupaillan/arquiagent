import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { AiError } from "@arquiagent/ai-adapter";
import { describe, expect, it } from "vitest";
import { guessScale, keyOf, recognise } from "../src/index.ts";
import {
  equipo,
  GOOD,
  kitchen,
  MM,
  NO_SCULTA,
  PHOTOS,
  reply,
  scripted,
  tempDir,
} from "./helpers.ts";

const meta = { orgId: "org-inventada" };
const go = ({ ai }: ReturnType<typeof scripted>, geometry = kitchen(), maxTokens?: number) =>
  recognise(
    { geometry, photos: PHOTOS, outDir: tempDir() },
    { ai, meta, ...(maxTokens !== undefined && { maxTokens }) },
  );

describe("the guess of the size", () => {
  it("comes from the ceiling, then a door, then the longest wall", () => {
    const geometry = kitchen();
    // The invented ceiling is at 2.700 mm, and it is taken for one of 2.400.
    expect(guessScale(geometry)).toBeCloseTo((MM * 2400) / 2700, 1);
    geometry.ceiling = null;
    expect(guessScale(geometry)).toBeCloseTo((MM * 2000) / 2050, 1);
    geometry.openings = [];
    expect(guessScale(geometry)).toBeCloseTo((MM * 4000) / 5000, 1);
  });
});

describe.skipIf(NO_SCULTA)("recognising before there is a size", () => {
  it("says what each thing is, and with which guess", async () => {
    const { recognised, stopped } = await go(scripted(reply(GOOD)));
    expect(stopped).toBeNull();
    const room = recognised?.built.room;
    expect(room?.names).toEqual({
      b1: "el horno",
      b2: "el mesón",
      b3: "la cocina",
      b4: "la campana",
    });
    expect(room?.vanos.map(({ tipo, bisagra }) => [tipo, bisagra])).toEqual([
      ["puerta", "derecha"],
      ["ventana", "izquierda"],
    ]);
    const factor = MM / (room?.mm_per_unit ?? 0);
    expect((room?.equipos[0]?.alto.mm ?? 0) * factor).toBeCloseTo(1700, 0);
    expect(recognised?.cache_key).toBe(keyOf({ geometry: kitchen(), photos: PHOTOS }));
  });

  it("a box that was cut or joined has no name of its own", async () => {
    const answer = {
      ...GOOD,
      partir: [{ bulto: "b2", lado: "ancho" as const, cortes: [0.5] }],
      equipos: [
        ...GOOD.equipos.filter(({ bultos }) => bultos[0] !== "b2"),
        equipo(["b2/1"], "meson", "mesón"),
        equipo(["b2/2"], "lavafondos", "lavafondos"),
      ],
    };
    const { recognised } = await go(scripted(reply(answer)));
    expect(Object.keys(recognised?.built.room.names ?? {})).toEqual(["b1", "b3", "b4"]);
  });

  it("does not repeat to the person the millimetres of the guess", async () => {
    const geometry = kitchen();
    geometry.ceiling = null;
    const { recognised } = await go(scripted(reply(GOOD)), geometry);
    expect(recognised?.built.room.avisos.filter((text) => /mm/.test(text))).toEqual([]);
  });

  it("cut by the service, it gives nothing to keep", async () => {
    const down = scripted({ error: new AiError("USAGE_LIMIT", "límite") });
    expect(await go(down)).toEqual({ recognised: null, stopped: "USAGE_LIMIT" });
  });
});

describe.skipIf(NO_SCULTA)("the program that the worker runs", () => {
  const script = fileURLToPath(new URL("../scripts/recognise.ts", import.meta.url));

  it("asks Opus through its command, and leaves the answer and the calls in the folder", () => {
    const [folder, bin] = [tempDir(), tempDir()];
    const geometry = kitchen();
    writeFileSync(join(folder, "geometry.json"), JSON.stringify(geometry));
    PHOTOS.forEach(({ bytes }, i) =>
      writeFileSync(join(folder, geometry.photos[i]?.file ?? ""), bytes),
    );
    const result = {
      type: "result",
      is_error: false,
      structured_output: GOOD,
      usage: { input_tokens: 900, output_tokens: 90 },
      modelUsage: { "claude-opus-5-6": {} },
    };
    // Nobody is asked: this stands in for the command of Claude Code.
    writeFileSync(
      join(bin, "claude"),
      `#!${process.execPath}\nprocess.stdin.resume().on("end", () => console.log(${JSON.stringify(JSON.stringify(result))}));\n`,
      { mode: 0o755 },
    );
    const run = (...args: string[]) =>
      execFileSync(process.execPath, [script, ...args], {
        env: {
          PATH: [bin, dirname(process.execPath), "/usr/bin", "/bin"].join(delimiter),
          HOME: folder,
          ...(process.env.SCULTA_BIN && { SCULTA_BIN: process.env.SCULTA_BIN }),
        },
      });
    const read = (name: string) =>
      JSON.parse(readFileSync(join(folder, name), "utf8")) as Record<string, unknown>;

    run("key", folder);
    expect(existsSync(join(folder, "calls.json"))).toBe(false);
    run("run", folder, "org-inventada");
    const { recognised } = read("out.json") as Awaited<ReturnType<typeof recognise>>;
    expect(recognised?.built.room.names.b1).toBe("el horno");
    expect(read("key.json")).toEqual({ cache_key: recognised?.cache_key });
    expect(read("calls.json")).toMatchObject([
      { orgId: "org-inventada", purpose: "scan", billing: "subscription", usd: 0, ok: true },
    ]);
  });
});
