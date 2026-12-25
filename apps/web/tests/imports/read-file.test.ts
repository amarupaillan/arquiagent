import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { WHOLE } from "../../lib/imports/contract";
import { readCadFile } from "../../lib/imports/read-file";
import { keepAlive, SLOW } from "../../lib/imports/slow";
import { reading } from "./fixture";

const FILE = new TextEncoder().encode("%PDF-1.7 de mentira");

// El límite amplio es por el disco: `sed` o `cp` en frío pueden demorar varios segundos.
describe("correr el lector", { timeout: 30_000 }, () => {
  let folder = "";
  let temp = "";
  /**
   * Programa de mentira que recibe los mismos argumentos que Python. Es siempre el mismo ejecutable y
   * cambia solo lo que carga: macOS revisa cada ejecutable nuevo, y eso puede demorar muchos segundos.
   */
  const program = (body: string): string => {
    writeFileSync(join(folder, "body.sh"), `${body}\n`);
    return join(folder, "python");
  };
  const run = (python: string, options: Parameters<typeof readCadFile>[3] = {}) =>
    readCadFile(FILE, "pdf", WHOLE, {
      env: { CAD_PYTHON: python, PATH: "/usr/bin:/bin", ALGUNA_CLAVE: "no-debe-salir" },
      ...options,
    });

  beforeAll(() => {
    folder = mkdtempSync(join(tmpdir(), "import-programs-"));
    temp = mkdtempSync(join(tmpdir(), "import-temp-"));
    writeFileSync(join(folder, "ok.json"), JSON.stringify(reading()));
    writeFileSync(join(folder, "python"), `#!/bin/sh\n. "${folder}/body.sh"\n`);
    chmodSync(join(folder, "python"), 0o700);
    execFileSync(program("exit 0")); // la revisión de macOS ocurre aquí
    vi.stubEnv("TMPDIR", temp);
  }, 120_000);
  afterAll(() => {
    vi.unstubAllEnvs();
    for (const path of [folder, temp]) rmSync(path, { recursive: true, force: true });
  });
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  /** Pase lo que pase, el plano del cliente no queda en el disco. */
  const clean = () => expect(readdirSync(temp)).toEqual([]);

  it("avisa lo que el lector va anotando mientras trabaja", async () => {
    const wall = { op: "wall.add", id: "w1", a: { x: 0, y: 0 }, b: { x: 4000, y: 0 } };
    writeFileSync(
      join(folder, "walls.json"),
      JSON.stringify({
        step: "structure",
        zone: null,
        zones: null,
        found: { walls: 1, openings: 0, equipment: 0, furniture: 0 },
        ops: [{ ...wall, thickness: 150, kind: "existing" }],
        pieces: [],
      }) + '\n{"t":"otra cosa"}\n',
    );
    const python = program(
      `log=$(sed 's/.*"progress_path":"\\([^"]*\\)".*/\\1/'); cat "${folder}/walls.json" >> "$log"
cat "${folder}/ok.json"`,
    );
    const seen: string[] = [];
    await run(python, { onProgress: (event) => seen.push(event.step) });
    expect(seen).toEqual(["structure"]);
    clean();
  });

  it("le pasa el archivo y el pedido, sin claves, y borra lo que escribió", async () => {
    const seen = join(folder, "seen");
    const python = program(
      `cat > "${seen}.json"; env > "${seen}.env"; echo "$@" > "${seen}.args"
path=$(sed 's/.*"path":"\\([^"]*\\)".*/\\1/' "${seen}.json"); cp "$path" "${seen}.pdf"
cat "${folder}/ok.json"`,
    );
    expect(await run(python)).toEqual(reading());
    expect(JSON.parse(readFileSync(`${seen}.json`, "utf8"))).toMatchObject({
      kind: "pdf",
      ...WHOLE,
    });
    expect(readFileSync(`${seen}.pdf`)).toEqual(Buffer.from(FILE));
    expect(readFileSync(`${seen}.args`, "utf8").trim()).toBe("-I -m cad_worker.plan_import");
    expect(readFileSync(`${seen}.env`, "utf8")).not.toContain("no-debe-salir");
    clean();
  });

  it("muestra el motivo del rechazo", async () => {
    const python = program(`cat >/dev/null; echo '{"error":"Tiene clave."}'; exit 2`);
    await expect(run(python)).rejects.toMatchObject({ status: 422, message: "Tiene clave." });
    clean();
  });

  it.each([
    ["se cae", "cat >/dev/null; echo secreto >&2; exit 1"],
    ["contesta otra cosa", "cat >/dev/null; echo '{\"version\":1}'"],
    ["no contesta", "cat >/dev/null"],
    ["rechaza sin motivo", "cat >/dev/null; exit 2"],
  ])("si %s, lo dice en simple", async (_name, body) => {
    const python = program(body);
    await expect(run(python)).rejects.toMatchObject({ code: "READ_FAILED" });
    clean();
  });

  it("si no existe el programa, también limpia", async () => {
    await expect(run(join(folder, "nadie"))).rejects.toMatchObject({ code: "READ_FAILED" });
    clean();
  });

  it("corta al que demora, al que escribe sin fin y al que ya nadie espera", async () => {
    await expect(run(program("exec sleep 20"), { timeoutMs: 100 })).rejects.toMatchObject({
      code: "TOO_SLOW",
    });
    clean();
    await expect(run(program("exec yes 0123456789"), { maxBytes: 100_000 })).rejects.toMatchObject({
      code: "TOO_MUCH",
    });
    clean();
    const leaving = new AbortController();
    const waiting = run(program("exec sleep 20"), { signal: leaving.signal });
    setTimeout(() => leaving.abort(), 50);
    await expect(waiting).rejects.toMatchObject({ code: "GONE" });
    clean();
  });
});

describe("una respuesta que demora", () => {
  const after = (ms: number, response: Response) =>
    new Promise<Response>((done) => setTimeout(() => done(response), ms));

  it("si alcanza, contesta tal cual", async () => {
    const quick = await keepAlive(after(1, Response.json({ a: 1 }, { status: 422 })), 500);
    expect(quick.status).toBe(422);
    expect(quick.headers.has(SLOW)).toBe(false);
  });

  it("si no, manda espacios y al final lo mismo", async () => {
    const slow = await keepAlive(after(60, Response.json({ a: 1 }, { status: 422 })), 10);
    expect(slow.status).toBe(200);
    expect(slow.headers.get(SLOW)).toBe("1");
    const text = await slow.text();
    expect(text).toMatch(/^ {2,}\{/);
    expect(JSON.parse(text)).toEqual({ a: 1 });
  });
});
