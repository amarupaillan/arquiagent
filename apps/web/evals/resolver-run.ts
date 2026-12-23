/**
 * Pasa una frase por el mismo camino que la pantalla, sin pantalla ni base de datos: respuestas cortas,
 * terminaciones, librería, reglas del plano y el paso que busca cómo resolver. La usan `resolver.ts`
 * y `tests/understand/solve/bank.test.ts`.
 */
import type { Op } from "@arquiagent/ops-schema";
import { type Command, readPlan } from "@arquiagent/plan-contract";
import raw from "@arquiagent/plan-contract/fixtures/cocina-en-l.json" with { type: "json" };
import { finishesSaid, normalFinish } from "@arquiagent/scene-core";

import { type FinishReading, readFinish } from "../lib/finishes/model.ts";
import { readForAll } from "../lib/finishes/rules.ts";
import { type Around, followUp, talkOf } from "../lib/finishes/talk.ts";
import { asksProduct, sayProduct } from "../lib/library/say.ts";
import { sayDoor, speaksOfDoor } from "../lib/library/say-door.ts";
import { componentTalk, justOk } from "../lib/understand/component-talk.ts";
import { planDrawingOf } from "../lib/understand/drawing.ts";
import { piecesOf } from "../lib/understand/pieces.ts";
import { plain } from "../lib/understand/quantities.ts";
import { aboutPlan, askRender } from "../lib/understand/render-talk.ts";
import { planApplier, planResolver } from "../lib/understand/resolver.ts";
import { understand } from "../lib/understand/route.ts";
import { aboutFinish, cannotSee, ordersPlan } from "../lib/understand/solve/small-talk.ts";
import { type Rung, solve } from "../lib/understand/solve/solver.ts";
import type { PlanDoc, Selected, View } from "../lib/understand/types.ts";
import bank from "./resolver.json" with { type: "json" };

export interface Case {
  group: "simple" | "intencion" | "ambigua";
  said: string;
  mode: "plano" | "maqueta";
  selected?: string[];
  /** Lo último que se puso, ya aceptado. */
  last?: [target: string, material: string];
  /** Lo que debería pasar, en palabras. */
  should: string;
  /**
   * Cómo se comprueba. `answers`: contesta sin cambiar nada. `does`: las órdenes que valen. `finish`: la
   * terminación que queda. `asks`: palabras, sin tildes, y alguna tiene que salir en las
   * opciones; vacía, vale cualquier pregunta con opciones propias.
   */
  expect:
    "answers" | { does?: string[]; asks?: string[]; finish?: { material?: string; tile?: number } };
  /** Necesita IA para quedar bien. Sin ella basta con no cambiar nada y dejar algo que tocar. */
  ai?: boolean;
}
export const CASES = bank.cases as Case[];

export type Got =
  | { kind: "did"; commands: Command[]; said: string }
  | { kind: "asked"; text: string; options: string[] }
  | { kind: "answered" }
  /** Pasó al lector grande del plano, que aquí no se mide. */
  | { kind: "reader" };
/**
 * `good`: lo que debía. `waits`: sin IA dejó algo que tocar, pero no lo que debía. `reader`: le toca al
 * lector grande. `dead`: sin salida. `wrong`: cambió algo que no pidió, o preguntó otra cosa.
 */
export type Verdict = "good" | "waits" | "reader" | "dead" | "wrong";

/** La cocina en L, con un mesón, una campana y un lavavajillas más ancho que la puerta. */
export function evalKitchen(): PlanDoc {
  const read = readPlan(structuredClone(raw));
  if (!read.ok) throw new Error(read.detail);
  const { equipment } = read.plan;
  const add = (id: string, label: string, w: number, d: number, x: number, y: number) => {
    equipment[id] = {
      id,
      label,
      footprint: { w, d },
      position: { x, y },
      rotation: 0,
      provisional: true,
    };
    return equipment[id];
  };
  add("e2", "mesón", 1800, 700, 1200, 350);
  Object.assign(add("e3", "campana", 1200, 900, 2800, 450), { mount: "wall", base_z: 2000 });
  add("e4", "lavavajillas", 1050, 950, 1200, 1500);
  return read.plan;
}

const PLAN: View = { kind: "plan", rotation_deg: 0 };
const SCENE: View = {
  kind: "scene",
  camera: {
    position: { x: 1500, y: 4000, z: 1600 },
    target: { x: 1500, y: 0, z: 1200 },
    fov_deg: 60,
  },
};

/** `ladder` vacía: sin IA, como en la demostración o con el tope del día usado. */
export async function runCase(item: Case, ladder: readonly Rung[] = []): Promise<Got> {
  const { said, mode, last } = item;
  const doc = evalKitchen();
  if (last) doc.finishes = { [last[0]]: normalFinish({ material: last[1] }) };
  const view = mode === "plano" ? PLAN : SCENE;
  const pieces = new Map(piecesOf(doc).map((piece) => [piece.id, piece]));
  const ids = item.selected ?? [];
  const selected = ids.map((id): Selected => {
    const piece = pieces.get(id);
    if (!piece) throw new Error(`«${said}» usa una pieza que no existe: ${id}`);
    return { id, type: piece.type, label: piece.name };
  });
  const turns = last
    ? [
        {
          said: "cambia la terminación",
          answer:
            finishesSaid(doc, [
              {
                op: "finish.set",
                target: last[0],
                finish: normalFinish({ material: last[1] }),
              },
            ]) ?? "",
        },
      ]
    : [];
  const [small] = ladder;
  const raws = (ops: readonly Op[], words: string): Got => ({
    kind: "did",
    commands: [{ verb: "raw", ops: [...ops] }],
    said: words,
  });
  const asked = (text: string, options: ReadonlyArray<{ label: string }>): Got => ({
    kind: "asked",
    text,
    options: options.map(({ label }) => label),
  });

  const about = { said, doc: doc as never, selected: ids, recent: [] };
  const around: Around = { plan: doc, view, selected: ids, last: last ? [last[0]] : [] };
  if (askRender(said)) return { kind: "answered" };
  if (followUp(said, [], false) || cannotSee(said) || justOk(said)) return { kind: "answered" };
  const inside = componentTalk(about);
  if (
    mode === "maqueta" &&
    (!inside || inside.finish || readForAll(said, around)?.kind === "ops")
  ) {
    const read = readForAll(said, around);
    if (read?.kind === "ops") return raws(read.ops, read.said);
    if (read?.kind === "question") return asked(read.text, read.options);
    if (read && small) {
      const model: FinishReading = await readFinish(
        { said, talk: talkOf(around), turns },
        { ai: small.ai, model: small.model },
      );
      if (model.kind === "ops") return raws(model.ops, model.said);
      if (model.kind === "question" && model.options.length > 0) {
        return asked(model.text, model.options);
      }
    }
    if (read?.best?.ops.length) return asked("¿Pongo lo que sí entendí?", [read.best]);
  } else if (mode === "plano" && !inside && aboutFinish(said) && !ordersPlan(said)) {
    return asked("Se ven en la maqueta.", [{ label: "Ponerlo en la maqueta" }]);
  }

  const place = { said, doc, view, space: "r1", selected: ids, products: [], newId: () => "e-n1" };
  const product = asksProduct(said)
    ? (sayDoor(place) ?? sayProduct(place))
    : speaksOfDoor(said)
      ? sayDoor(place)
      : null;
  if (product?.kind === "commands") {
    return { kind: "did", commands: product.commands, said: "" };
  }
  if (product?.kind === "question") return asked(product.text, product.options);
  const first = await understand(
    { said, selected, doc, view, awaiting: null },
    {
      resolve: planResolver,
      apply: planApplier,
      ai: small ? { ai: small.ai, model: small.model } : null,
      drawing: planDrawingOf,
      taught: async () => null,
      background: async () => ({ similar: [], lessons: [], knowledge: [] }),
    },
  );
  if (first.kind === "ops") return { kind: "did", commands: first.commands, said: first.said };
  if (first.kind === "control") return { kind: "answered" };
  if (first.kind === "question" && first.options.length > 0) {
    return asked(first.text, first.options);
  }
  if (first.kind === "escalate" && (mode === "plano" || aboutPlan(said, ids.length > 0))) {
    return { kind: "reader" };
  }
  const tried = first.kind === "cannot" ? { why: first.message, tried: first.commands } : {};
  const solved = await solve(
    { said, doc, view, selected, mode, space: "r1", turns, lessons: [], ...tried },
    { ladder, resolve: planResolver, apply: planApplier },
  );
  return solved.kind === "do"
    ? { kind: "did", commands: solved.commands, said: solved.said }
    : asked(solved.text, solved.options);
}

/** Lo que se ofrece cuando no hay ninguna pista: no es haberlo entendido. */
const GENERIC = /^(?:Marcar|Ver la lista)/;

export function judgeCase({ expect, ai }: Case, got: Got, withAi = false): Verdict {
  if (got.kind === "reader") return "reader";
  if (got.kind === "answered") return expect === "answers" ? "good" : "wrong";
  if (expect === "answers") return "wrong";
  if (got.kind === "asked") {
    if (got.options.length === 0) return "dead";
    // Sin IA contesta lo de siempre, aunque alguna palabra calce.
    if (ai && !withAi) return "waits";
    const { asks } = expect;
    const useful = got.options.filter((label) => !GENERIC.test(label));
    if (!asks || useful.length === 0) return "wrong";
    const said = plain(useful.join(" | "));
    return asks.length === 0 || asks.some((word) => said.includes(word)) ? "good" : "wrong";
  }
  const { does, finish } = expect;
  const finishes = got.commands.flatMap((command) =>
    command.verb === "raw"
      ? command.ops.flatMap((op) => (op.op === "finish.set" ? [op.finish] : []))
      : [],
  );
  if (finishes.length > 0) {
    const fits = finishes.every(
      ({ material, tile }) =>
        (finish?.material === undefined || material === finish.material) &&
        (finish?.tile === undefined || tile?.w === finish.tile),
    );
    return finish && fits ? "good" : "wrong";
  }
  return got.commands.length > 0 && got.commands.every(({ verb }) => does?.includes(verb))
    ? "good"
    : "wrong";
}
