/**
 * Mide la lectura de terminaciones con la IA chica, con frases que las reglas no entienden completas.
 * Gasta de verdad: se corre a mano, desde `apps/web`.
 *
 *   AI_PROVIDER=claude-cli node evals/finishes.ts [--guides]
 *
 * `--guides` agrega las guías de `knowledge/` que están sin medir.
 */
import { resolve } from "node:path";

import { selectAiProvider } from "@arquiagent/ai-adapter";
import simple from "@arquiagent/plan-contract/fixtures/cocina-simple.json" with { type: "json" };
import { readPlan } from "@arquiagent/plan-contract";
import { colourNamed, sceneOf } from "@arquiagent/scene-core";

import { readByRules } from "../lib/finishes/rules.ts";
import { readFinish } from "../lib/finishes/model.ts";
import type { Turn } from "../lib/finishes/talk.ts";
import { systemFor } from "../lib/understand/guides.ts";

const GUIDES = process.argv.includes("--guides");
const ROOT = resolve(import.meta.dirname, "../../../knowledge");

interface Case {
  said: string;
  turns?: Turn[];
  /** Lo que tiene que aparecer en la respuesta, tal como sale en JSON. */
  has: string[];
  kind?: string;
}
const hex = (name: string): string => colourNamed(name)?.hex ?? "?";
const FLOOR = { "*:floor": { material: "porcelanato", color: hex("gris oscuro") } };
const before: Turn[] = [
  { said: "piso de porcelanato gris oscuro", answer: "Porcelanato gris oscuro en el piso." },
];
const CASES: Case[] = [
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
  { said: "algo más cálido, tirando a arena", turns: before, has: ["*:floor", "color"] },
  { said: "ponle un piso que no resbale, tipo industrial, gris", has: ["floor"] },
  { said: "quiero los muros como de hospital, blancos y lavables hasta el cielo", has: ["walls"] },
  { said: "la cubierta del lavaplatos en silestone negro", has: ["top"], kind: "question" },
  { said: "déjame el piso tipo tablero de ajedrez", has: [], kind: "question" },
  { said: "todo lo de metal en un tono cobrizo viejo", has: ["cobre-envejecido"] },
  {
    said: "el piso como madera pero que sea cerámico, tablas de 20 por 120",
    has: ["porcelanato-madera", '"w":200', '"h":1200'],
  },
  { said: "córreme el refrigerador para la izquierda", has: [], kind: "other" },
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
  { said: "cerámica blanca en los muros hasta 1,80", has: ["walls", "1800"] },
  { said: "sube la campana 10", has: [], kind: "other" },
  { said: "que se vea más moderno", has: [], kind: "question" },
];

const read = readPlan(structuredClone(simple));
if (!read.ok) throw new Error(read.detail);
const base = read.plan;
const provider = selectAiProvider(process.env, { cliTimeoutMs: 40_000 })?.primary;
if (!provider) throw new Error("Falta AI_PROVIDER.");
const model = process.env.AI_MODEL_COMMAND || "claude-haiku-5-5";

async function measure({ said, turns = [], has, kind = "ops" }: Case) {
  const plan = structuredClone(base);
  if (turns === before) plan.finishes = structuredClone(FLOOR);
  const talk = {
    plan,
    scene: sceneOf(plan),
    space: "*",
    last: turns === before ? ["*:floor"] : [],
  };
  const spent = { calls: 0, input: 0, output: 0 };
  const started = performance.now();
  const answer = await readFinish(
    { said, talk, turns },
    {
      model,
      ai: {
        generateObject: async (request) => {
          const response = await provider!.generateObject({
            ...request,
            system: GUIDES
              ? await systemFor("finish", request.system, { said }, { trial: true, root: ROOT })
              : request.system,
          });
          spent.calls += 1;
          spent.input += response.usage.inputTokens;
          spent.output += response.usage.outputTokens;
          return response;
        },
      },
    },
  );
  const text = JSON.stringify(answer);
  const ok = answer.kind === kind && has.every((part) => text.includes(part));
  return {
    said,
    rules: readByRules(said, talk)?.kind ?? "-",
    ok,
    ms: Math.round(performance.now() - started),
    spent,
    answer: text.slice(0, 420),
  };
}

const results: Awaited<ReturnType<typeof measure>>[] = [];
const queue = [...CASES];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) results.push(await measure(next));
  }),
);
for (const item of results) console.log(JSON.stringify(item));
const sum = (of: (item: (typeof results)[number]) => number): number =>
  results.reduce((total, item) => total + of(item), 0);
console.log(
  `${sum((item) => Number(item.ok))} de ${results.length}; por frase: ${Math.round(sum((i) => i.spent.input) / results.length)} de entrada, ${Math.round(sum((i) => i.spent.output) / results.length)} de salida, ${Math.round(sum((i) => i.ms) / results.length)} ms`,
);
