/**
 * Mide de una vez todo lo que falta medir de los expertos, de lo más barato a lo más caro:
 *
 *   pnpm --filter @arquiagent/web medir [--dry] [--solo finish,component] [--fotos <carpeta>]
 *     [--que todo|prompt|guia] [--times 3] [--max-usd 20] [--out <carpeta>]
 *
 * Usa la suscripción de la CLI `claude`, en el Mac del dueño. Cada respuesta queda guardada: si se
 * corta (o se llega al límite de uso), la misma orden sigue donde quedó. Deja `tabla.md` y
 * `detalle.json` en la carpeta. `--dry` no llama a nadie: dice cuánto habría que preguntar.
 * `--fotos` son fotos de equipos con su nombre en el archivo: `horno-combi.jpg`, o
 * `horno-combi__marca.jpg` si la marca se lee en la foto.
 */
import "./resolve.ts";

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { createClaudeCliProvider } from "@arquiagent/ai-adapter";

// Hoy es sin nada encendido, aunque el computador lo tenga puesto.
delete process.env.AI_EXPERTS;
const { benches, measure, pictures, reach, Stop, tableOf } = await import("./medir-run.ts");
type Variant = import("./medir-run.ts").Variant;

const { values } = parseArgs({
  options: {
    dry: { type: "boolean", default: false },
    solo: { type: "string" },
    fotos: { type: "string" },
    que: { type: "string", default: "todo" },
    times: { type: "string", default: "3" },
    "max-usd": { type: "string", default: "20" },
    out: { type: "string" },
  },
});
/** Desde dónde se dio la orden: pnpm se cambia de carpeta. */
const from = process.env.INIT_CWD ?? process.cwd();
const variant = values.que as Variant;
const times = Number(values.times);
const usd = Number(values["max-usd"]);
if (!["todo", "prompt", "guia"].includes(variant) || !(times >= 1) || !(usd > 0)) {
  console.error("Revise --que, --times y --max-usd.");
  process.exit(1);
}
const out = resolve(from, values.out ?? join(import.meta.dirname, "../../../reference/mediciones"));
const drawn = join(out, "dibujos");
mkdirSync(drawn, { recursive: true });

const missing = pictures().filter(({ file }) => !existsSync(join(drawn, file)));
if (missing.length > 0) {
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch().catch(() => chromium.launch({ channel: "chrome" }));
  const page = await browser.newPage({ viewport: { width: 1600, height: 1200 } });
  for (const { file, page: html } of missing) {
    await page.setContent(html);
    await page.screenshot({ path: join(drawn, file), type: "jpeg", quality: 72 });
  }
  await browser.close();
}

const only = values.solo?.split(",");
const all = benches({ drawn, photos: values.fotos && resolve(from, values.fotos) }).filter(
  ({ call }) => !only || only.includes(call),
);
const planned = await Promise.all(
  all.map(async (bench) => ({ bench, ...(await reach(bench, times, variant)) })),
);
planned.sort((a, b) => a.usd - b.usd);
for (const { bench, calls, usd: cost } of planned) {
  console.log(
    `${bench.title}: ${bench.missing ?? `${calls} preguntas, cerca de USD ${cost.toFixed(2)} a precio de API`}`,
  );
}
if (values.dry) process.exit(0);

const cli = createClaudeCliProvider({ timeoutMs: 300_000 });
const budget = { usd, used: 0 };
const done: Awaited<ReturnType<typeof measure>>[] = [];
const waiting = planned.map(({ bench }) => bench);
const save = (): string => {
  const table = tableOf(done, waiting);
  writeFileSync(join(out, "tabla.md"), `${table}\n`);
  const detail = done.map(({ bench, rows, before, after }) => ({
    call: bench.call,
    variant,
    before,
    after,
    rows,
  }));
  writeFileSync(join(out, "detalle.json"), JSON.stringify(detail, null, 2));
  return table;
};
let stopped: string | null = null;
for (const { bench } of planned) {
  if (bench.missing) continue;
  console.log(`\nMidiendo: ${bench.title}`);
  try {
    const measured = await measure(bench, {
      live: (request) => cli.generateObject(request),
      folder: join(out, "respuestas"),
      times,
      variant,
      budget,
      onGroup: (n, of) => process.stdout.write(`\r${n} de ${of}`),
    });
    done.push(measured);
    waiting.splice(waiting.indexOf(bench), 1);
    save();
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    stopped = error.message;
    break;
  }
}
console.log(`\n\n${save()}\n\nQuedó en ${join(out, "tabla.md")}`);
if (stopped) console.log(`Se cortó: ${stopped} La misma orden sigue donde quedó.`);
