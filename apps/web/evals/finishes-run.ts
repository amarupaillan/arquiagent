/** Las frases de terminaciones y su nota. Lo usan `finishes.ts` y `medir.ts`. */
import type { ObjectRequest, ObjectResponse } from "@arquiagent/ai-adapter";
import simple from "@arquiagent/plan-contract/fixtures/cocina-simple.json" with { type: "json" };
import { readPlan } from "@arquiagent/plan-contract";
import { colourNamed, sceneOf } from "@arquiagent/scene-core";

import { type FinishReading, readFinish } from "../lib/finishes/model.ts";
import { readByRules } from "../lib/finishes/rules.ts";
import type { Turn } from "../lib/finishes/talk.ts";
import type { Verdict } from "./componentes-run.ts";

export interface Case {
  said: string;
  turns?: Turn[];
  /** Lo que tiene que aparecer en la respuesta, tal como sale en JSON. */
  has: string[];
  kind?: FinishReading["kind"];
  /** Reserva: no se mira mientras se ajusta. */
  held?: boolean;
}
const hex = (name: string): string => colourNamed(name)?.hex ?? "?";
const FLOOR = { "*:floor": { material: "porcelanato", color: hex("gris oscuro") } };
const before: Turn[] = [
  { said: "piso de porcelanato gris oscuro", answer: "Porcelanato gris oscuro en el piso." },
];
export const CASES: Case[] = [
  {
    said: "no me gusta, más chiquititas, de veinte por veinte",
    turns: before,
    has: ['"w":200', "porcelanato"],
  },
  {
    said: "mejor que la fragüe se note, negra y gruesa de medio centímetro",
    turns: before,
    has: ['"mm":5', hex("negro")],
  },
  {
    said: "algo más cálido, tirando a arena",
    held: true,
    turns: before,
    has: ["*:floor", "color"],
  },
  { said: "ponle un piso que no resbale, tipo industrial, gris", has: ["floor"] },
  { said: "quiero los muros como de hospital, blancos y lavables hasta el cielo", has: ["walls"] },
  {
    said: "la cubierta del lavaplatos en silestone negro",
    held: true,
    has: ["top"],
    kind: "question",
  },
  { said: "déjame el piso tipo tablero de ajedrez", has: [], kind: "question" },
  { said: "todo lo de metal en un tono cobrizo viejo", has: ["cobre-envejecido"] },
  {
    said: "el piso como madera pero que sea cerámico, tablas de 20 por 120",
    held: true,
    has: ["porcelanato-madera", '"w":200', '"h":1200'],
  },
  { said: "córreme el refrigerador para la izquierda", held: true, has: [], kind: "other" },
  {
    said: "dale",
    turns: [
      {
        said: "piso gris",
        answer: "¿De qué material lo quiere?",
        options: ["Porcelanato gris", "Epóxico gris"],
      },
    ],
    has: [],
    kind: "question",
  },
  {
    said: "alrededor del lavaplatos algo antideslizante de goma, unos 80 cm",
    has: ["zone.add", "goma"],
  },
  // De knowledge/maqueta/casos.md. La primera es de Amaru.
  {
    said: "Puedes poner un pavimento porcelanato gris oscuro con palmeta 20x20",
    has: ["porcelanato", '"w":200', '"h":200'],
  },
  { said: "cerámica blanca en los muros hasta 1,80", held: true, has: ["walls", "1800"] },
  { said: "sube la campana 10", has: [], kind: "other" },
  { said: "que se vea más moderno", has: [], kind: "question" },
];

const read = readPlan(structuredClone(simple));
if (!read.ok) throw new Error(read.detail);
const base = read.plan;

export async function runFinish(
  { said, turns = [], has, kind = "ops" }: Case,
  ask: (request: ObjectRequest) => Promise<ObjectResponse>,
  model: string,
) {
  const plan = structuredClone(base);
  if (turns === before) plan.finishes = structuredClone(FLOOR);
  const talk = {
    plan,
    scene: sceneOf(plan),
    space: "*",
    last: turns === before ? ["*:floor"] : [],
  };
  const answer = await readFinish({ said, talk, turns }, { model, ai: { generateObject: ask } });
  const text = JSON.stringify(answer);
  const right = answer.kind === kind && has.every((part) => text.includes(part));
  // Preguntar o no poder deja la maqueta como estaba.
  const verdict: Verdict = right ? "right" : answer.kind === "ops" ? "wrong" : "safe";
  return { answer, text, verdict, rules: readByRules(said, talk)?.kind ?? "-" };
}
