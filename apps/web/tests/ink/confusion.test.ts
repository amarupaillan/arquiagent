import { writeFileSync } from "node:fs";

import { apply, type Doc } from "@arquiagent/plan-core";
import { describe, expect, it } from "vitest";

import simple from "../../../../packages/plan-contract/fixtures/cocina-simple.json";
import ell from "../../../../packages/plan-contract/fixtures/cocina-en-l.json";
import { Command, readPlan } from "../../../../packages/plan-contract/src/index";
import { type InkReading, readInk } from "../../lib/ink/recognise";
import { hand } from "./hand";
import { type Fixture, GESTURES, type Scenario } from "./scenarios";

/**
 * Tabla de confusión con trazos SINTÉTICOS (no son del arquitecto): cada marca se dibuja muchas
 * veces con temblor de 1 a 3 mm de vidrio, en tres zooms y sobre los dos planos de ejemplo. Semillas
 * fijas. `INK_REPORT=ruta.md` guarda la tabla; `INK_SEEDS=n` dibuja n veces más y
 * `INK_SALT=n` cambia de semillas.
 */
const load = (name: Fixture["name"], raw: unknown): Fixture => {
  const read = readPlan(raw);
  if (!read.ok) throw new Error(read.detail);
  return { name, doc: read.plan };
};
const FIXTURES = [load("simple", simple), load("ell", ell)];
/** El plano entero en el iPad, a medio acercar y de cerca. */
const ZOOMS = [0.1, 0.2, 0.4];
const PER_CELL = 10;
const SEEDS = Number(process.env["INK_SEEDS"] ?? 1);
/** Otra familia de trazos: para medir con marcas que no se usaron al ajustar los límites. */
const SALT = Number(process.env["INK_SALT"] ?? 0);

type Outcome = "right" | "ask" | "unknown" | "select" | "wrong";
interface Row {
  total: number;
  right: number;
  ask: number;
  unknown: number;
  select: number;
  wrong: number;
  slips: string[];
}

function outcome(scenario: Scenario, readings: InkReading[]): Outcome {
  if (scenario.right(readings)) return "right";
  const kinds = readings.map((reading) => reading.result.kind);
  if (kinds.includes("command")) return "wrong";
  if (kinds.includes("ask")) return "ask";
  return kinds.includes("select") ? "select" : "unknown";
}

function run(name: string, times: number, tremor?: [number, number]): Row {
  const row: Row = { total: 0, right: 0, ask: 0, unknown: 0, select: 0, wrong: 0, slips: [] };
  const gesture = GESTURES[name];
  if (!gesture) throw new Error(name);
  const salt = [...name].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) >>> 0, 7 + SALT);
  for (let i = 0; i < times; i += 1) {
    for (const fixture of FIXTURES) {
      for (const pxPerMm of ZOOMS) {
        const seed = salt + i * 7919 + pxPerMm * 1000 + (fixture.name === "ell" ? 500_000 : 0);
        const scenario = gesture(hand(seed, pxPerMm, tremor), fixture);
        if (!scenario) continue;
        const readings = readInk(scenario.strokes, fixture.doc, { pxPerMm });
        const result = outcome(scenario, readings);
        row.total += 1;
        row[result] += 1;
        if (result === "wrong") {
          const got = readings.map((r) => (r.result.kind === "command" ? r.result.command : 0));
          row.slips.push(
            `${fixture.name} ${pxPerMm} #${seed} ${scenario.about}: ${JSON.stringify(got)}`,
          );
        }
        for (const { result: reading } of readings) {
          const commands =
            reading.kind === "command"
              ? [reading.command]
              : reading.kind === "ask"
                ? reading.options.flatMap((option) => (option.command ? [option.command] : []))
                : [];
          for (const command of commands) {
            // Toda orden, también la de una opción, cumple el contrato y el motor la acepta.
            Command.parse(command);
            if (command.verb !== "raw") continue;
            const applied = apply(fixture.doc as unknown as Doc, command.ops);
            if (!applied.ok) throw new Error(`${name} #${seed}: ${JSON.stringify(applied)}`);
          }
        }
      }
    }
  }
  return row;
}

const NAMES = Object.keys(GESTURES);
const FIRST_NON_COMMAND = NAMES.indexOf("cruz sobre dos piezas superpuestas");

function table(rows: Map<string, Row>): string {
  const lines = [...rows].map(
    ([name, r]) =>
      `| ${name} | ${r.total} | ${r.right} | ${r.ask} | ${r.unknown} | ${r.select} | ${r.wrong} |`,
  );
  return [
    "| marca | dibujadas | correcta | pregunta | no entendida | elige | orden equivocada |",
    "|---|---|---|---|---|---|---|",
    ...lines,
  ].join("\n");
}

describe("recogniser on synthetic strokes", () => {
  const rows = new Map(NAMES.map((name) => [name, run(name, PER_CELL * SEEDS)]));
  const all = [...rows.values()];
  const report = process.env["INK_REPORT"];
  if (report) {
    const slips = [...rows].flatMap(([name, row]) => row.slips.map((slip) => `- ${name}: ${slip}`));
    writeFileSync(report, `${table(rows)}\n\n${slips.join("\n")}\n`);
  }

  it("draws at least 30 variants of each mark", () => {
    expect(Math.min(...all.map((row) => row.total))).toBeGreaterThanOrEqual(30);
  });

  it("gives a wrong command in under 2 % of all the marks", () => {
    const wrong = all.reduce((sum, row) => sum + row.wrong, 0);
    const total = all.reduce((sum, row) => sum + row.total, 0);
    expect(wrong / total).toBeLessThan(0.02);
  });

  it.each(NAMES)("%s: hardly ever a wrong command", (name) => {
    const row = rows.get(name) as Row;
    expect(row.wrong / row.total, row.slips.join("\n")).toBeLessThan(0.05);
  });

  it.each(NAMES.slice(0, FIRST_NON_COMMAND))("%s: understood most of the time", (name) => {
    const row = rows.get(name) as Row;
    expect(row.right / row.total).toBeGreaterThan(0.6);
  });

  it("does not get dangerous with twice the tremor: it asks more", () => {
    const shaky = NAMES.map((name) => run(name, PER_CELL / 2, [3, 5]));
    const wrong = shaky.reduce((sum, row) => sum + row.wrong, 0);
    const total = shaky.reduce((sum, row) => sum + row.total, 0);
    expect(wrong / total).toBeLessThan(0.03);
  }, 20_000);
});
