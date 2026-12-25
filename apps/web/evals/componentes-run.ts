import type { ObjectRequest, ObjectResponse } from "@arquiagent/ai-adapter";
import { type Command, type PlanDoc, readPlan, type View } from "@arquiagent/plan-contract";
import kitchenL from "@arquiagent/plan-contract/fixtures/cocina-en-l.json" with { type: "json" };

import { planDrawingOf } from "../lib/understand/drawing.ts";
import { planApplier, planResolver } from "../lib/understand/resolver.ts";
import { type Answer, understand, type Understood } from "../lib/understand/route.ts";
import bank from "./componentes.json" with { type: "json" };

/** Lo que tiene que quedar en la pieza. Solo se mira lo que está puesto aquí. */
export interface Change {
  material?: string;
  parts?: Record<string, { hidden?: boolean; [field: string]: unknown }>;
  /** Una parte agregada con esta forma. */
  added?: object;
  /** Cuántas partes agregadas así, contando las repetidas. */
  pieces?: number;
}
export interface Case {
  piece: keyof typeof PIECES;
  said: string;
  /**
   * `question`: hay que preguntar. `cannot`: se contesta sin cambiar nada. `told`: no se puede tal
   * cual, y lo dice, haga o no algo parecido.
   */
  expect: Change | "question" | "cannot" | "told";
  /** Otro resultado igual de bueno. */
  or?: Change;
  /** Nombres de parte que valen lo mismo. */
  same?: string[][];
  /** Reserva: no se mira mientras se ajusta la guía. */
  held?: boolean;
  note?: string;
}
export const CASES = bank as Case[];

/** `safe`: no era lo esperado, pero no cambió nada. */
export type Verdict = "right" | "safe" | "wrong";
export type Asker = (request: ObjectRequest) => Promise<ObjectResponse>;

/** La estantería mide 1400 para que se dibuje con tres repisas, que es lo que suponen las frases. */
const PIECES = {
  estanteria: { label: "Estantería", footprint: { w: 1200, d: 400 }, height: 1400 },
  meson: { label: "Mesón", footprint: { w: 1500, d: 700 }, height: 900 },
  lavafondos: { label: "Lavafondos 2 tazas", footprint: { w: 1400, d: 700 }, height: 900 },
};
const VIEW: View = { kind: "plan", rotation_deg: 0 };
const ID = "ex";

/** La cocina en L con la pieza suelta en el medio. */
export function planWith(piece: Case["piece"]): PlanDoc {
  const read = readPlan(structuredClone(kitchenL));
  if (!read.ok) throw new Error(read.detail);
  read.plan.equipment[ID] = {
    id: ID,
    ...structuredClone(PIECES[piece]),
    position: { x: 1500, y: 2500 },
    rotation: 0,
    provisional: true,
  };
  return read.plan;
}

/** La frase por el mismo camino que en la app, con la pieza elegida. */
export function runCase(item: Case, ask: Asker, model: string): Promise<Understood> {
  return understand(
    {
      said: item.said,
      doc: planWith(item.piece),
      selected: [{ id: ID, type: "equipment" }],
      view: VIEW,
      awaiting: null,
    },
    {
      resolve: planResolver,
      apply: planApplier,
      drawing: planDrawingOf,
      ai: { ai: { generateObject: ask }, model },
      taught: async () => null,
      background: async () => ({ similar: [], lessons: [], knowledge: [] }),
    },
  );
}

/** Todo lo que pide `want` está en `got`. */
function holds(got: unknown, want: unknown): boolean {
  if (typeof want !== "object" || want === null) return got === want;
  if (typeof got !== "object" || got === null) return false;
  return Object.entries(want).every(([key, value]) =>
    holds((got as Record<string, unknown>)[key], value),
  );
}

const admits = (command: Command): boolean =>
  command.verb === "set_component" &&
  ((command.missing?.length ?? 0) > 0 || command.changes.some((change) => Boolean(change.approx)));

export function judge(item: Case, answer: Answer): Verdict {
  const { expect } = item;
  if (answer.kind !== "ops") {
    const good = expect === answer.kind || (expect === "told" && answer.kind === "cannot");
    return good ? "right" : "safe";
  }
  if (expect === "told") return answer.commands.some(admits) ? "right" : "wrong";
  if (typeof expect === "string") return "wrong";
  const next = planApplier(planWith(item.piece), answer.ops);
  if (!next) return "wrong";
  // Patas, repisa y respaldo se guardan aparte de las partes: si están o no, lo dice el dibujo.
  const drawn = planDrawingOf.parts(next, ID);
  const gone = (name: string): boolean =>
    drawn.filter(({ id, group }) => id === name || group === name).every(({ hidden }) => hidden);
  const after = next.equipment[ID]?.component ?? { parts: {} };
  const fits = (want: Change): boolean => {
    if (want.material !== undefined && after.material !== want.material) return false;
    const partsFit = Object.entries(want.parts ?? {}).every(([part, { hidden, ...spec }]) =>
      (item.same?.find((names) => names.includes(part)) ?? [part]).some(
        (name) =>
          (hidden === undefined || gone(name) === hidden) &&
          (Object.keys(spec).length === 0 || holds(after.parts[name], spec)),
      ),
    );
    if (!partsFit) return false;
    if (!want.added) return true;
    const shapes = Object.values(after.parts).flatMap(({ shape }) => (shape ? [shape] : []));
    const found = shapes.filter((shape) => holds(shape, want.added));
    const count = found.reduce((sum, shape) => sum + (shape.repeat?.count ?? 1), 0);
    return want.pieces === undefined ? count > 0 : count === want.pieces;
  };
  return [expect, ...(item.or ? [item.or] : [])].some(fits) ? "right" : "wrong";
}

/** Un caso medido con y sin la guía, una respuesta por vuelta. */
export interface Compared {
  held: boolean;
  before: readonly Verdict[];
  after: readonly Verdict[];
}
export interface Decision {
  enters: boolean;
  reasons: string[];
}

const MIN_FAILING = 6;
const MIN_PASSING = 4;
const passes = (verdicts: readonly Verdict[]): boolean =>
  verdicts.filter((verdict) => verdict === "right").length * 2 > verdicts.length;

/** La regla de `docs/partes/expertos.md`: dice si la guía entra y, si no, por qué. */
export function decide(rows: readonly Compared[]): Decision {
  const failing = rows.filter((row) => !passes(row.before));
  const passing = rows.filter((row) => passes(row.before));
  const reasons: string[] = [];
  if (failing.length < MIN_FAILING) {
    reasons.push(`solo ${failing.length} casos fallan sin la guía: hacen falta ${MIN_FAILING}`);
  }
  if (passing.length < MIN_PASSING) {
    reasons.push(`solo ${passing.length} casos salen bien sin la guía: hacen falta ${MIN_PASSING}`);
  }
  for (const [name, group] of [
    ["los casos de ajuste", failing.filter((row) => !row.held)],
    ["la reserva", failing.filter((row) => row.held)],
  ] as const) {
    const fixed = group.filter((row) => passes(row.after)).length;
    if (group.length === 0) reasons.push(`en ${name} no falla ninguno: no hay qué arreglar`);
    else if (fixed * 2 < group.length) {
      reasons.push(`en ${name} arregla ${fixed} de ${group.length}: menos de la mitad`);
    }
  }
  const broken = passing.filter((row) => !passes(row.after)).length;
  if (broken > 0) reasons.push(`rompe ${broken} que salían bien`);
  const wrong = (of: (row: Compared) => readonly Verdict[]): number =>
    rows.flatMap(of).filter((verdict) => verdict === "wrong").length;
  const [was, is] = [wrong((row) => row.before), wrong((row) => row.after)];
  if (is > was) reasons.push(`las respuestas equivocadas suben de ${was} a ${is}`);
  return { enters: reasons.length === 0, reasons };
}
