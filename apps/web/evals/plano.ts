/**
 * Mide las guías `leer-plano-*` y compara modelos: los mismos recortes, sin las guías y con ellas.
 *
 *   pnpm medir:plano ver       no llama a la IA: deja los recortes en una carpeta para mirarlos
 *   pnpm medir:plano corta     4 zonas por plano, una vuelta
 *   pnpm medir:plano completa  todas las zonas, tres vueltas
 *
 * Mira los planos públicos de `evals/planos` y, si están, los de la oficina en `reference/planos` (o en
 * la carpeta de PLANOS_PRIVADOS), que no van al repo. Cada plano es `nombre.pdf` y `nombre.casos.json`.
 * Usa la suscripción de la CLI `claude`, en el Mac del dueño. Deja el detalle en `reference/medicion-plano.json`.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { createClaudeCliProvider } from "@arquiagent/ai-adapter";

import { Crops, Reading } from "../lib/imports/contract.ts";
import { type Crop, cropOrder, planCrops } from "../lib/imports/crop-plan.ts";
import { askCrops, type CropAnswer } from "../lib/imports/crops.ts";
import { type Compared, decide, type Verdict } from "./componentes-run.ts";
import { type Case, caseOf, judge, named, plansIn, platesIn } from "./plano-run.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    models: { type: "string", default: "claude-sonnet-5-6,claude-opus-5-6" },
    times: { type: "string" },
    zones: { type: "string" },
    "max-usd": { type: "string", default: "40" },
    /** No muestra uno por uno los casos de reserva. */
    quiet: { type: "boolean", default: false },
  },
});
const MODES = { ver: [0, 16], corta: [1, 4], completa: [3, 16] } as const;
const mode = (positionals[0] ?? "corta") as keyof typeof MODES;
if (!Object.hasOwn(MODES, mode)) throw new Error("Use ver, corta o completa.");
const times = Number(values.times ?? MODES[mode][0]);
const zones = Number(values.zones ?? MODES[mode][1]);
const models = values.models.split(",");
const REPO = resolve(import.meta.dirname, "../../..");
const ROOT = join(REPO, "knowledge");

function python(request: object): unknown {
  const out = execFileSync(
    process.env.CAD_PYTHON || join(REPO, ".venv/bin/python"),
    ["-I", "-m", "cad_worker.plan_import"],
    { input: JSON.stringify(request), maxBuffer: 256 * 1024 * 1024 },
  );
  return JSON.parse(out.toString("utf8"));
}

const PUBLIC = join(import.meta.dirname, "planos");
const plates = platesIn(PUBLIC);
const PRIVATE = resolve(process.env.PLANOS_PRIVADOS ?? join(REPO, "reference/planos"));
const found = [PUBLIC, PRIVATE].filter(existsSync).flatMap(plansIn);
if (found.length === 0) console.log("Sin planos de la oficina: solo las láminas públicas.");

const read = found.flatMap(({ name: plan, path, cases }) => {
  const reading = Reading.parse(python({ path, kind: "pdf" }));
  // Con la reserva de 16 zonas de la app, y solo las que tienen algún caso.
  const crops = planCrops(reading, 16)
    .crops.filter((crop) => crop.doubts.some((doubt) => caseOf(cases, reading, doubt)))
    .slice(0, zones);
  const folder = mkdtempSync(join(tmpdir(), "arquiagent-eval-"));
  try {
    const order = join(folder, "pedido.json");
    writeFileSync(order, JSON.stringify(cropOrder(reading, crops)));
    const drawn = Crops.parse(python({ path: order, kind: "crops" })).crops;
    return [
      { plan, cases, reading, crops, images: new Map(drawn.map(({ id, png }) => [id, png])) },
    ];
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

// Salteadas: por orden de nombre saldrían juntas todas las de reserva.
const every = Math.max(1, Math.ceil(plates.length / zones));
const seen = mode === "corta" ? plates.filter((_, i) => i % every === 0) : plates;
const plans: Array<{ plan: string; crops: Crop[]; images: Map<string, string> }> = [
  ...seen.map(({ name, crop, image }) => ({
    plan: name,
    crops: [crop],
    images: new Map([[crop.id, image]]),
  })),
  ...read,
];
/** Cada caso con su duda. */
const asked = [
  ...seen.flatMap(({ name: plan, crop, cases }) =>
    crop.doubts.flatMap(({ id }, index) => {
      const item = cases[index];
      return item ? [{ plan, id, item }] : [];
    }),
  ),
  ...read.flatMap(({ plan, cases, reading, crops }) =>
    crops.flatMap(({ doubts }) =>
      doubts.flatMap((doubt) => {
        const item = caseOf(cases, reading, doubt);
        return item ? [{ plan, id: doubt.id, item }] : [];
      }),
    ),
  ),
];
console.log(
  `${asked.length} de ${[...found, ...plates].reduce((sum, { cases }) => sum + cases.length, 0)} casos, en ${count(plans)} recortes.`,
);

if (mode === "ver") {
  const folder = join(REPO, "reference/recortes");
  mkdirSync(folder, { recursive: true });
  for (const { plan, crops, images } of plans) {
    for (const { id, doubts } of crops) {
      writeFileSync(join(folder, `${plan}-${id}.png`), images.get(id) ?? "", "base64");
      console.log(
        `${plan}-${id}: ${doubts.map((d, i) => `${i + 1} ${d.text ?? d.id}`).join(", ")}`,
      );
    }
  }
  console.log(`Los recortes quedaron en ${folder}`);
  process.exit(0);
}

const cli = createClaudeCliProvider({ timeoutMs: 180_000 });
const said: unknown[] = [];
const out = join(REPO, "reference/medicion-plano.json");
let total = 0;
for (const model of models) await measure(model);
console.log(`\nGasto total a precio de API: USD ${total.toFixed(2)}. Detalle en ${out}`);

async function measure(model: string): Promise<void> {
  console.log(`\n=== ${model}`);
  const verdicts = new Map(
    asked.map((one) => [one, { before: [] as Verdict[], after: [] as Verdict[] }]),
  );
  const names = { before: [] as boolean[], after: [] as boolean[] };
  const spent = { before: { usd: 0, ms: 0 }, after: { usd: 0, ms: 0 } };
  for (let time = 0; time < times; time += 1) {
    for (const side of ["before", "after"] as const) {
      for (const { plan, crops, images } of plans) {
        const started = performance.now();
        const look = async (some: Crop[]) => {
          const usd = Number(values["max-usd"]) - total;
          const trial = side === "after";
          const result = await askCrops(some, images, (r) => cli.generateObject(r), {
            model,
            usd,
            trial,
            root: ROOT,
          });
          total += result.usd;
          spent[side].usd += result.usd;
          return result;
        };
        const first = await look(crops);
        // Una falla pasajera no bota una medición de una hora: se prueba otra vez.
        const again = crops.filter(({ id }) => first.skipped.includes(id));
        const { answers, skipped } = again.length > 0 ? await look(again) : first;
        if (again.length > 0) answers.push(...first.answers);
        spent[side].ms += performance.now() - started;
        // Sin respuesta no hay nota: contarla como falla ensuciaría la comparación.
        if (skipped.length > 0) throw new Error(`Quedaron zonas sin mirar en ${plan}: ${skipped}.`);
        const byId = new Map(answers.map((answer): [string, CropAnswer] => [answer.id, answer]));
        for (const one of asked.filter((item) => item.plan === plan)) {
          const answer = byId.get(one.id);
          verdicts.get(one)?.[side].push(judge(one.item, answer));
          const name = named(one.item, answer);
          if (name !== null) names[side].push(name);
          said.push({ model, time, side, plan, case: one.item, answer });
        }
        writeFileSync(out, JSON.stringify(said, null, 2));
      }
    }
  }
  const rows = asked.map((one): Compared & { plan: string; item: Case } => ({
    plan: one.plan,
    item: one.item,
    held: one.item.held ?? false,
    ...(verdicts.get(one) ?? { before: [], after: [] }),
  }));
  for (const { plan, item, held, before, after } of rows) {
    if (values.quiet && held) continue;
    const where = item.text ?? item.at?.join(", ");
    console.log(`${plan} ${where} (${item.what})\n   sin: ${before}\n   con: ${after}`);
  }
  const strict = rows.filter(({ item }) => item.is.length === 1);
  const loose = rows.filter(({ item }) => item.is.length > 1);
  for (const [name, side] of [
    ["Sin las guías", "before"],
    ["Con las guías", "after"],
  ] as const) {
    const tell = (group: typeof rows): string => {
      const all = group.flatMap((row) => row[side]);
      const of = (verdict: Verdict) => all.filter((one) => one === verdict).length;
      return `${of("right")} bien, ${of("safe")} sin saber y ${of("wrong")} mal, de ${all.length}`;
    };
    const { usd, ms } = spent[side];
    console.log(
      `${name}, con una sola respuesta válida: ${tell(strict)}. Con dos: ${tell(loose)}. ` +
        `Nombre correcto: ${names[side].filter(Boolean).length} de ${names[side].length}. ` +
        `USD ${(usd / times).toFixed(2)} a precio de API y ${Math.round(ms / 1000 / times)} s por vuelta.`,
    );
  }
  // Los de dos respuestas son más fáciles de acertar: se informan, pero no deciden.
  const { enters, reasons } = decide(strict);
  console.log(enters ? "Las guías entran." : `Las guías no entran: ${reasons.join("; ")}.`);
}

function count(of: ReadonlyArray<{ crops: readonly Crop[] }>): number {
  return of.reduce((sum, { crops }) => sum + crops.length, 0);
}
