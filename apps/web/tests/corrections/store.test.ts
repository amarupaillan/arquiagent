import { appendFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type CorrectionStore,
  createFileCorrections,
  createMemoryCorrections,
  RETENTION_DAYS,
} from "../../lib/corrections/store.ts";
import { toExample } from "../../lib/corrections/similar.ts";
import { correction, daysAgo, moveBy, NOW, ORG_A, ORG_B } from "./fixture.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "arquiagent-corrections-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

const query = { org: ORG_A, surface: "plan" as const, types: ["equipment"] };

describe.each<[string, () => CorrectionStore]>([
  ["en memoria", () => createMemoryCorrections(() => NOW)],
  ["en archivos", () => createFileCorrections(dir, () => NOW)],
])("registro %s", (_name, create) => {
  it("guarda, anota cómo terminó y conserva una sola por id", async () => {
    const store = create();
    const item = correction("córrela 50 a la derecha", { outcome: "pending" });
    await store.add(item);
    const final = { command: moveBy("left"), ops: [], revision_id: null };
    expect(
      await store.settle(ORG_A, item.id, { outcome: "corrected", wrong: "direction", final }),
    ).toBe(true);
    expect(await store.list(ORG_A)).toEqual([
      { ...item, outcome: "corrected", wrong: "direction", final },
    ]);
    await expect(store.add(item)).rejects.toThrow();
  });

  it("rechaza lo que no cumple el contrato", async () => {
    const store = create();
    await expect(store.add({ ...correction("x"), org_id: "../otra" })).rejects.toThrow();
    await expect(store.add({ ...correction("x"), extra: 1 } as never)).rejects.toThrow();
    expect(await store.list(ORG_A)).toEqual([]);
  });

  it("una organización nunca ve ni cambia lo de otra", async () => {
    const store = create();
    const mine = correction("córrela 50 a la derecha");
    const theirs = correction("córrela 50 a la derecha", { org_id: ORG_B });
    await store.add(mine);
    await store.add(theirs);
    expect((await store.list(ORG_A)).map((item) => item.id)).toEqual([mine.id]);
    const found = await store.similar({ ...query, said: "córrela 50 a la derecha" });
    expect(found.map((item) => item.id)).toEqual([mine.id]);
    expect(await store.settle(ORG_A, theirs.id, { outcome: "undone" })).toBe(false);
    expect((await store.list(ORG_B))[0]?.outcome).toBe("accepted");
  });

  it("escrituras a la vez no se pierden", async () => {
    const store = create();
    const items = Array.from({ length: 20 }, () => correction("súbela 10"));
    await Promise.all(items.map((item) => store.add(item)));
    expect(await store.list(ORG_A)).toHaveLength(20);
  });
});

describe.each<[string, () => CorrectionStore]>([
  ["en memoria", () => createMemoryCorrections(() => NOW)],
  ["en archivos", () => createFileCorrections(dir, () => NOW)],
])("cuánto se guarda %s", (_name, create) => {
  const transcripts = async (store: CorrectionStore, org = ORG_A) =>
    (await store.list(org)).map((item) => item.asked.transcript);

  it("olvidar un plano borra lo suyo, y solo en su organización", async () => {
    const store = create();
    const other = "99999999-9999-4999-8999-999999999999";
    const mine = correction("uno");
    await store.add(mine);
    await store.add(correction("dos", { project_id: other }));
    await store.add(correction("tres", { org_id: ORG_B }));
    expect(await store.forgetProject(ORG_A, mine.project_id as string)).toBe(1);
    expect(await transcripts(store)).toEqual(["dos"]);
    expect(await transcripts(store, ORG_B)).toEqual(["tres"]);
    expect(await store.settle(ORG_A, mine.id, { outcome: "accepted" })).toBe(false);
  });

  it("lo que pasó el plazo ya no aparece", async () => {
    const store = create();
    await store.add(correction("vieja", { at: daysAgo(RETENTION_DAYS + 1) }));
    await store.add(correction("reciente", { at: daysAgo(RETENTION_DAYS - 1) }));
    expect(await transcripts(store)).toEqual(["reciente"]);
  });

  it("no acepta una sola anotación gigante", async () => {
    const store = create();
    const huge = correction("x");
    huge.agent.ops = Array.from({ length: 250 }, (_, index) => ({
      op: "note.add",
      id: `n${index}`,
      position: { x: 0, y: 0 },
      text: "a".repeat(500),
      stroke_ids: [],
    })) as never;
    await expect(store.add(huge)).rejects.toThrow("demasiado grande");
    expect(await transcripts(store)).toEqual([]);
  });
});

describe("archivos", () => {
  const fileA = () => join(dir, "corrections", `${ORG_A}.jsonl`);

  it("una línea a medias no se lleva la siguiente", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await createFileCorrections(dir, () => NOW).add(correction("uno"));
    appendFileSync(fileA(), '{"id":"cortada');
    const store = createFileCorrections(dir, () => NOW);
    await store.add(correction("dos"));
    expect((await store.list(ORG_A)).map((item) => item.asked.transcript)).toEqual(["uno", "dos"]);
  });

  it("al olvidar o vencer, también desaparece del disco", async () => {
    const store = createFileCorrections(dir, () => NOW);
    const mine = correction("frase privada");
    await store.add(mine);
    await store.settle(ORG_A, mine.id, { outcome: "undone" });
    await store.forgetProject(ORG_A, mine.project_id as string);
    expect(readFileSync(fileA(), "utf8")).not.toContain("frase privada");
    await store.add(correction("frase vencida", { at: daysAgo(RETENTION_DAYS + 1) }));
    await store.list(ORG_A);
    expect(readFileSync(fileA(), "utf8")).not.toContain("frase vencida");
    expect(statSync(fileA()).mode & 0o777).toBe(0o600);
  });

  it("al llegar al tamaño máximo bota lo más antiguo", async () => {
    const store = createFileCorrections(dir, () => NOW, { maxBytes: 20_000 });
    for (let n = 0; n < 60; n += 1) await store.add(correction(`frase ${n}`));
    expect(statSync(fileA()).size).toBeLessThanOrEqual(20_000);
    const left = (await store.list(ORG_A)).map((item) => item.asked.transcript);
    expect(left.at(-1)).toBe("frase 59");
    expect(left).not.toContain("frase 0");
    expect(left.length).toBeGreaterThan(5);
  });

  it("sigue ahí al reiniciar, y solo lo lee su dueño", async () => {
    const item = correction("súbela 10");
    await createFileCorrections(dir).add(item);
    expect(await createFileCorrections(dir).list(ORG_A)).toEqual([item]);
    const file = join(dir, "corrections", `${ORG_A}.jsonl`);
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it("no sale de su carpeta", async () => {
    await expect(createFileCorrections(dir).list("../../etc/passwd")).rejects.toThrow();
    expect(readdirSync(dir)).toEqual([]);
  });

  it("una línea rota o de otra organización se salta y se avisa", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const store = createFileCorrections(dir);
    const item = correction("súbela 10");
    await store.add(item);
    const foreign = JSON.stringify(correction("súbela 10", { org_id: ORG_B }));
    appendFileSync(join(dir, "corrections", `${ORG_A}.jsonl`), `{"a":\n${foreign}\n`);
    expect(await store.list(ORG_A)).toEqual([item]);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('"lines":2'));
  });
});

describe("parecidas", () => {
  const find = async (said: string, items: ReturnType<typeof correction>[]) => {
    const store = createMemoryCorrections(() => NOW);
    for (const item of items) await store.add(item);
    return (await store.similar({ ...query, said })).map((item) => item.asked.transcript);
  };

  it("mira la superficie, y trae a lo más tres", async () => {
    const items = [1, 2, 3, 4].map((n) => correction(`córrala ${n}0 a la derecha`));
    items.push(correction("córrela 50 a la derecha", { surface: "scene" }));
    expect(await find("córrela 70 a la derecha", items)).toHaveLength(3);
    expect(await find("córrela 70 a la derecha", items)).not.toContain("córrela 50 a la derecha");
  });

  it("no trae lo que no se parece ni lo que quedó sin desenlace", async () => {
    expect(await find("córtale el borde a 45", [correction("córrela 50 a la derecha")])).toEqual(
      [],
    );
    expect(
      await find("súbela 10", [
        correction("súbela 10", { outcome: "pending" }),
        correction("súbela 10", { outcome: "abandoned" }),
      ]),
    ).toEqual([]);
  });

  it("prefiere el mismo tipo de pieza, lo corregido y lo reciente", async () => {
    const wall = correction("arrímala al fondo uno", {
      context: { revision_id: null, entity_types: ["wall"] },
    });
    const same = correction("arrímala al fondo dos");
    expect((await find("arrímala al fondo", [wall, same]))[0]).toBe("arrímala al fondo dos");
    const fixed = correction("arrímala al fondo tres", { right: moveBy("up") });
    expect((await find("arrímala al fondo", [same, fixed]))[0]).toBe("arrímala al fondo tres");
    const old = correction("arrímala al fondo cuatro", { at: daysAgo(400) });
    expect((await find("arrímala al fondo", [old, same]))[0]).toBe("arrímala al fondo dos");
  });

  it("como ejemplo lleva lo entendido y lo correcto", () => {
    expect(toExample(correction("al fondo 20", { right: moveBy("up", 200) }))).toEqual({
      said: "al fondo 20",
      understood: moveBy("right"),
      right: moveBy("up", 200),
      outcome: "corrected",
    });
    expect(toExample(correction("x", { outcome: "pending" }))).toBeNull();
  });
});
