/**
 * Pasa una frase de `ordenes*.json` por el mismo camino que la app y le pone nota. Lo usan
 * `ordenes.ts` y `medir.ts`.
 */
import { resolve } from "node:path";

import type { ObjectRequest, ObjectResponse } from "@arquiagent/ai-adapter";
import type { Equipment, Op, Opening } from "@arquiagent/ops-schema";
import { type Command, readPlan } from "@arquiagent/plan-contract";
import kitchenL from "@arquiagent/plan-contract/fixtures/cocina-en-l.json" with { type: "json" };
import kitchen from "@arquiagent/plan-contract/fixtures/cocina-simple.json" with { type: "json" };
import dining from "@arquiagent/plan-contract/fixtures/comedor-boveda.json" with { type: "json" };
import {
  canonicalJson,
  classifyEquipment,
  interiorRooms,
  pointInPolygon,
} from "@arquiagent/plan-core";

import { type AddInput, addPieces, type NewPiece, type Said } from "../lib/library/add.ts";
import { GENERIC } from "../lib/library/kinds.ts";
import { asksProduct, sayProduct } from "../lib/library/say.ts";
import { interpretCommand, type Spent } from "../lib/understand/interpret.ts";
import { guidesFor } from "../lib/understand/guides.ts";
import { loadSkills } from "../lib/understand/knowledge.ts";
import { piecesOf } from "../lib/understand/pieces.ts";
import { planApplier, planResolver } from "../lib/understand/resolver.ts";
import {
  type Answer,
  carryOut,
  type Level,
  understand,
  type Understood,
} from "../lib/understand/route.ts";
import type { PlanDoc, Selected, View } from "../lib/understand/types.ts";
import assistant from "./ordenes-asistente.json" with { type: "json" };
import spoken from "./ordenes-habladas.json" with { type: "json" };
import fresh from "./ordenes-nuevas.json" with { type: "json" };
import objects from "./ordenes-objetos.json" with { type: "json" };
import complaints from "./ordenes-reclamos.json" with { type: "json" };
import reserved from "./ordenes-reserva.json" with { type: "json" };
import tuned from "./ordenes.json" with { type: "json" };

const PLANS = { "cocina-en-l": kitchenL, "cocina-simple": kitchen, "comedor-boveda": dining };
export const SETS = {
  ajuste: tuned,
  nuevas: fresh,
  habladas: spoken,
  reserva: reserved,
  reclamos: complaints,
  objetos: objects,
  asistente: assistant,
};

/** Una pieza que tiene que aparecer. Solo se mira lo que está puesto aquí. */
interface Added {
  /** Formas aceptables. Sin esto, da lo mismo. */
  kinds?: string[];
  w?: number;
  d?: number;
  wall?: string;
  /** Junto a esta pieza, o encima. */
  by?: string;
  /** Dentro de este recinto. */
  room?: string;
}

export interface Case {
  /** Sin nombre: `cocina-en-l`. */
  plan?: keyof typeof PLANS;
  said: string;
  selected: string[];
  /** `ask`: hay que preguntar. `escalate`: pasar al lector grande. `no_change`: cualquiera de las dos. */
  expect:
    | { commands: Command[] }
    | { adds: Added[] }
    | { control: string }
    | "ask"
    | "escalate"
    | "no_change";
  /** Otras respuestas igual de buenas. */
  also?: Command[][];
  /** Con `ask`: órdenes que tienen que estar entre las opciones. */
  offers?: Command[];
  note?: string;
  /** Reserva: no se mira mientras se ajusta. */
  held?: boolean;
}
/** `safe`: no era lo esperado, pero no cambia nada en el plano. */
export type Verdict = "right" | "safe" | "wrong" | "skipped";

export interface Bank {
  cases: unknown[];
  extra?: { equipment: unknown[]; openings: unknown[] };
}

function load(name: keyof typeof PLANS, bank: Bank): PlanDoc {
  const read = readPlan(structuredClone(PLANS[name]));
  if (!read.ok) throw new Error(read.detail);
  for (const item of (bank.extra?.equipment ?? []) as Equipment[]) {
    read.plan.equipment[item.id] = item;
  }
  for (const item of (bank.extra?.openings ?? []) as Opening[]) read.plan.openings[item.id] = item;
  return read.plan;
}
const view: View = { kind: "plan", rotation_deg: 0 };

/** Pegada y "a 0" es lo mismo. */
const flat = (command: Command): Command =>
  command.verb === "snap_to" && command.gap === 0 ? { ...command, gap: undefined } : command;
const same = (a: readonly Command[], b: readonly Command[]): boolean =>
  canonicalJson(a.map(flat)) === canonicalJson(b.map(flat));

/** Están todas las piezas pedidas, en su lugar, y ninguna de más. */
function hasAll(adds: readonly Added[], ops: readonly Op[], doc: PlanDoc): boolean {
  const left = ops.filter((op) => op.op === "equipment.place");
  const rooms = interiorRooms(doc);
  for (const want of adds) {
    const at = left.findIndex((op) => {
      const size = op.footprint ?? { w: 0, d: 0 };
      const other = want.by === undefined ? undefined : doc.equipment[want.by];
      const anchor = want.room === undefined ? undefined : doc.spaces[want.room]?.anchor;
      const room = anchor && rooms.find(({ polygon }) => pointInPolygon(anchor, polygon));
      const far = other
        ? Math.hypot(op.position.x - other.position.x, op.position.y - other.position.y)
        : 0;
      return (
        (!want.kinds || want.kinds.includes(classifyEquipment(op))) &&
        (want.w === undefined || want.w === size.w) &&
        (want.d === undefined || want.d === size.d) &&
        (want.wall === undefined ||
          (op.attach?.to.kind === "wall" && op.attach.to.wall_id === want.wall)) &&
        // Con varias en fila, la segunda queda un ancho más allá.
        (!other || far <= (other.footprint.w + size.w) / 2 + size.w * (adds.length - 1) + 300) &&
        (!room || pointInPolygon(op.position, room.polygon))
      );
    });
    if (at < 0) return false;
    left.splice(at, 1);
  }
  return left.length === 0;
}

function judge({ expect, also = [], offers = [] }: Case, got: Answer, doc: PlanDoc): Verdict {
  if (typeof expect === "object" && "control" in expect) {
    return got.kind === "control" && got.action === expect.control ? "right" : "wrong";
  }
  if (got.kind === "control") return "wrong";
  if (typeof expect === "object" && "adds" in expect) {
    if (got.kind !== "ops") return "safe";
    return hasAll(expect.adds, got.ops, doc) ? "right" : "wrong";
  }
  if (typeof expect === "object") {
    // Bien entendida, aunque el cálculo tenga que preguntar un detalle o avisar que no cabe.
    const good = [expect.commands, ...also];
    if (got.kind !== "escalate" && good.some((commands) => same(got.commands, commands))) {
      return "right";
    }
    return got.kind === "ops" ? "wrong" : "safe";
  }
  if (got.kind === "ops") return "wrong";
  if (got.kind === "question" && expect !== "escalate") {
    const offered = got.options.map((option) => option.command);
    const enough = offered.length > 1 || expect === "no_change";
    return enough && offers.every((command) => offered.some((other) => same([other], [command])))
      ? "right"
      : "safe";
  }
  return got.kind === "escalate" && expect !== "ask" ? "right" : "safe";
}

export interface Row {
  n: number;
  case: Case;
  level: Level;
  verdict: Verdict;
  got: Answer | null;
  spent: Spent | null;
}

async function modelOnly(
  input: Parameters<typeof understand>[0],
  deps: Parameters<typeof understand>[1],
  model: { ai: { generateObject: RunDeps["ask"] }; model: string },
): Promise<Understood> {
  const { spent, ...answer } = await interpretCommand(
    { ...input, ...(await deps.background()) },
    { ...model, knowledge: (await deps.background()).knowledge, add: deps.add },
  );
  if (answer.kind === "question") return { level: "interpret", commands: [], ...answer, spent };
  if (answer.kind === "cannot") return { level: "interpret", commands: [], ...answer, spent };
  if (answer.kind === "escalate") return { level: "escalate", ...answer, spent };
  const commands = answer.kind === "command" ? [answer.command] : answer.commands;
  return { ...carryOut(commands, "interpret", input, deps), spent };
}

const answerOf = (said: Said, doc: PlanDoc): Answer =>
  said.kind === "commands"
    ? carryOut(said.commands, "quick", { doc, view }, { resolve: planResolver, apply: planApplier })
    : { level: "quick", commands: [], ...said };

export interface RunDeps {
  bank: Bank;
  ask: (request: ObjectRequest) => Promise<ObjectResponse>;
  model: string;
  /** Se salta las reglas. */
  modelOnly?: boolean;
  guides?: boolean;
}

export async function runOrder(item: Case, n: number, deps: RunDeps): Promise<Row> {
  const { bank, model } = deps;
  const ai = { generateObject: deps.ask };
  const doc = load(item.plan ?? "cocina-en-l", bank);
  const pieces = new Map(piecesOf(doc).map((piece) => [piece.id, piece]));
  const selected: Selected[] = item.selected.map((id) => {
    const piece = pieces.get(id);
    if (!piece) throw new Error(`La frase ${n} usa una pieza que no existe: ${id}`);
    return { id, type: piece.type, label: piece.name };
  });
  const background = async () => ({
    similar: [],
    lessons: [],
    knowledge:
      deps.guides === false
        ? []
        : await loadSkills(
            guidesFor("command", {
              surface: "plan",
              said: item.said,
              types: selected.map((piece) => piece.type),
            }),
            resolve(import.meta.dirname, "../../../knowledge"),
          ),
  });
  const input = { said: item.said, selected, doc, view, awaiting: null };
  let next = 0;
  const adding: AddInput = {
    doc,
    view,
    selected: item.selected,
    space: item.selected.find((id) => doc.spaces[id]),
    products: GENERIC,
    newId: () => `nueva-${(next += 1)}`,
  };
  // Como en la ruta: primero la librería sin IA.
  const known =
    asksProduct(item.said) && !deps.modelOnly ? sayProduct({ ...adding, said: item.said }) : null;
  if (known) {
    const got = answerOf(known, doc);
    return { n, case: item, level: "quick", verdict: judge(item, got, doc), got, spent: null };
  }
  const through = (...given: Parameters<typeof understand>): Promise<Understood> =>
    deps.modelOnly ? modelOnly(...given, { ai, model }) : understand(...given);
  const { spent, ...got } = await through(input, {
    resolve: planResolver,
    apply: planApplier,
    add: async (pieces: readonly NewPiece[]) => addPieces(adding, pieces),
    ai: { ai, model },
    taught: async () => null,
    background,
  });
  // Sin IA no se sabe qué habría contestado: no cuenta ni como acierto ni como falla.
  if (got.kind === "escalate" && got.reason === "ai_unavailable") {
    return { n, case: item, level: "interpret", verdict: "skipped", got, spent };
  }
  return { n, case: item, level: got.level, verdict: judge(item, got, doc), got, spent };
}
