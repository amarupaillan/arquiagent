/**
 * Pasa una frase por el mismo camino que la pantalla, sin pantalla: conformidad, "no aparece",
 * terminaciones, reglas del plano y el paso que busca cómo resolver. `before` es el camino que había
 * antes de ese paso, para comparar. La usan `resolver.ts` y `tests/understand/solve/bank.test.ts`.
 */
import type { Command } from "@arquiagent/plan-contract";
import { applySceneOps, emptyScene, finishTalk, type SceneAnswer } from "@arquiagent/scene-core";
import type { SceneOp } from "@arquiagent/scene-core";

import type { Spent } from "../lib/understand/interpret.ts";
import { piecesOf } from "../lib/understand/pieces.ts";
import { aboutPlan, askRender } from "../lib/understand/render-talk.ts";
import { planApplier, planResolver } from "../lib/understand/resolver.ts";
import { understand } from "../lib/understand/route.ts";
import { aboutFinish, agrees, cannotSee, ordersPlan } from "../lib/understand/solve/small-talk.ts";
import { type Rung, solve } from "../lib/understand/solve/solver.ts";
import { talkFinish } from "../lib/understand/solve/tiles.ts";
import type { PlanDoc, Selected, View } from "../lib/understand/types.ts";
import bank from "./resolver.json" with { type: "json" };

export interface Case {
  said: string;
  mode: "plano" | "maqueta" | "render";
  selected?: string[];
  last?: [target: string, material: string];
  expect:
    "keeps" | { asks: string[] } | { finishes: Record<string, string> } | { commands: string[] };
  /** También vale que lo lea la IA grande del plano. */
  reader?: boolean;
}
export const CASES = bank.cases as unknown as Case[];

/** `dead`: quedó sin salida. `reader`: pasó al lector grande, que aquí no se puede medir. */
export type Got =
  | { kind: "did"; commands: Command[]; ops: readonly SceneOp[]; said: string }
  | { kind: "asked"; text: string; options: string[] }
  | { kind: "kept" }
  | { kind: "reader" }
  /** `button`: no se entendió, pero quedaba el botón "Que lo vea la IA". */
  | { kind: "dead"; text: string; button?: boolean };
/** `asked`: preguntó con opciones donde se esperaba. `wrong`: cambió algo que no pidió. */
export type Verdict = "resolved" | "asked" | "reader" | "dead" | "button" | "wrong" | "other";

const PLAN: View = { kind: "plan", rotation_deg: 0 };
const SCENE: View = {
  kind: "scene",
  camera: {
    position: { x: 1500, y: 6000, z: 1600 },
    target: { x: 1500, y: 0, z: 1200 },
    fov_deg: 60,
  },
};
const SPACE = "r1";

function setting(item: Case, doc: PlanDoc) {
  const ops: SceneOp[] = item.last
    ? [{ op: "finish.set", target: item.last[0], finish: { material: item.last[1] } }]
    : [];
  const put = applySceneOps(emptyScene("plan"), ops);
  if (!put.ok) throw new Error(put.message);
  const pieces = new Map(piecesOf(doc).map((piece) => [piece.id, piece]));
  const selected = (item.selected ?? []).map((id): Selected => {
    const piece = pieces.get(id);
    if (!piece) throw new Error(`«${item.said}» usa una pieza que no existe: ${id}`);
    return { id, type: piece.type, label: piece.name };
  });
  const read = (said: string): SceneAnswer | undefined =>
    finishTalk(said, { plan: doc, scene: put.scene, space: SPACE });
  const view = item.mode === "plano" ? PLAN : SCENE;
  return { scene: put.scene, last: item.last ? ops : null, selected, read, view };
}

const rules = (item: Case, doc: PlanDoc, selected: Selected[], view: View) =>
  understand(
    { said: item.said, selected, doc, view, awaiting: null },
    {
      resolve: planResolver,
      apply: planApplier,
      ai: null,
      taught: async () => null,
      background: async () => ({ similar: [], lessons: [], knowledge: [] }),
    },
  );

const ofScene = (answer: SceneAnswer): Got =>
  answer.kind === "ops"
    ? { kind: "did", commands: [], ops: answer.ops, said: answer.said }
    : answer.options.length > 0
      ? { kind: "asked", text: answer.text, options: answer.options.map(({ label }) => label) }
      : { kind: "dead", text: answer.text };

/** Como era antes: lo que nadie entendía terminaba en "No le entendí". */
export async function before(item: Case, doc: PlanDoc): Promise<Got> {
  const { said, mode } = item;
  const { selected, read, view } = setting(item, doc);
  if (askRender(said)) return { kind: "kept" };
  const answer = mode === "plano" ? undefined : read(said);
  if (answer) return ofScene(answer);
  const got = await rules(item, doc, selected, view);
  if (got.kind === "ops") return { kind: "did", commands: got.commands, ops: [], said: got.said };
  if (got.kind === "question") {
    return { kind: "asked", text: got.text, options: got.options.map(({ label }) => label) };
  }
  if (got.kind === "cannot") return { kind: "dead", text: got.message };
  if (got.kind === "control") return { kind: "kept" };
  return mode === "plano" || aboutPlan(said, selected.length > 0)
    ? { kind: "reader" }
    : { kind: "dead", text: "No le entendí.", button: true };
}

/** Como es ahora. `ladder` vacía: sin IA, como en la demostración o con el tope del día usado. */
export async function after(
  item: Case,
  doc: PlanDoc,
  ladder: readonly Rung[] = [],
): Promise<{ got: Got; spent: Spent[] }> {
  const { said, mode } = item;
  const { selected, read, view, last, scene } = setting(item, doc);
  const free = (got: Got) => ({ got, spent: [] });
  if (agrees(said)) return free({ kind: "kept" });
  if (cannotSee(said)) {
    const options = ["Ver la lista de piezas", ...(mode === "plano" ? [] : ["Ver todo"])];
    return free({ kind: "asked", text: "¿Qué es lo que no aparece?", options });
  }
  if (askRender(said)) return free({ kind: "kept" });
  if (mode === "plano" && aboutFinish(said) && !ordersPlan(said)) {
    const options = ["Ponerlo en la maqueta", "Que lo vea la IA"];
    return free({ kind: "asked", text: "Se ven en la maqueta.", options });
  }
  const answer = mode === "plano" ? undefined : talkFinish(said, { last, read });
  if (answer) return free(ofScene(answer));
  const first = await rules(item, doc, selected, view);
  if (first.kind === "ops") {
    return free({ kind: "did", commands: first.commands, ops: [], said: first.said });
  }
  if (first.kind === "question" && first.options.length > 0) {
    return free({
      kind: "asked",
      text: first.text,
      options: first.options.map((one) => one.label),
    });
  }
  if (first.kind === "escalate" && (mode === "plano" || aboutPlan(said, selected.length > 0))) {
    return free({ kind: "reader" });
  }
  const tried = first.kind === "cannot" ? { why: first.message, tried: first.commands } : {};
  const { spent, ...solved } = await solve(
    {
      said,
      doc,
      view,
      selected,
      mode,
      space: SPACE,
      scene,
      turns: turnsOf(item),
      lessons: [],
      ...tried,
    },
    { ladder, resolve: planResolver, apply: planApplier },
  );
  return {
    spent,
    got:
      solved.kind === "do"
        ? { kind: "did", commands: solved.commands, ops: solved.ops, said: solved.said }
        : solved.options.length > 0
          ? { kind: "asked", text: solved.text, options: solved.options.map(({ label }) => label) }
          : { kind: "dead", text: solved.text },
  };
}
const turnsOf = ({ last }: Case) =>
  last ? [{ said: "ponle una terminación", answer: `Puse ${last[1]} en ${last[0]}.` }] : [];

export function judgeCase({ expect, reader }: Case, got: Got): Verdict {
  if (got.kind === "dead") return got.button ? "button" : "dead";
  if (got.kind === "reader") return reader ? "reader" : "other";
  if (got.kind === "kept") return expect === "keeps" ? "resolved" : "other";
  if (got.kind === "did") {
    if (expect === "keeps" || "asks" in expect) return "wrong";
    if ("commands" in expect) {
      return got.commands.map(({ verb }) => verb).join() === expect.commands.join()
        ? "resolved"
        : "wrong";
    }
    const put = Object.fromEntries(
      got.ops.flatMap((op) => (op.op === "finish.set" ? [[op.target, op.finish.material]] : [])),
    );
    return JSON.stringify(put) === JSON.stringify(expect.finishes) ? "resolved" : "wrong";
  }
  if (got.options.length === 0) return "dead";
  if (expect === "keeps") return "other";
  if (!("asks" in expect)) return "asked";
  return expect.asks.every((text) => got.options.some((label) => label.startsWith(text)))
    ? "asked"
    : "other";
}
