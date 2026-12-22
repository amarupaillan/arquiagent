import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { demoScene } from "./demo.ts";
import { encodePng, renderStill, sceneFromJson } from "./index.ts";

const USAGE =
  "Uso: node packages/scene-render/src/cli.ts <escena.json | --demo> --out foto.png " +
  "[--width 1280] [--height 800] [--spp 64] [--seconds 60] [--workers N] [--seed 1] [--ev 0] [--raw]";

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      demo: { type: "boolean" },
      out: { type: "string" },
      width: { type: "string", default: "1280" },
      height: { type: "string", default: "800" },
      spp: { type: "string", default: "64" },
      seconds: { type: "string" },
      workers: { type: "string" },
      seed: { type: "string", default: "1" },
      ev: { type: "string", default: "0" },
      raw: { type: "boolean" },
    },
  });
  const file = positionals[0];
  if (!values.out || (values.demo === true) === (file !== undefined)) throw new Error(USAGE);
  const scene = file === undefined ? demoScene() : sceneFromJson(await readFile(file, "utf8"));
  const stop = new AbortController();
  process.once("SIGINT", () => stop.abort());
  let shown = -1;
  const photo = await renderStill(scene, {
    width: Number(values.width),
    height: Number(values.height),
    spp: Number(values.spp),
    seed: Number(values.seed),
    exposure_ev: Number(values.ev),
    denoise: values.raw !== true,
    signal: stop.signal,
    ...(values.seconds === undefined ? {} : { seconds: Number(values.seconds) }),
    ...(values.workers === undefined ? {} : { workers: Number(values.workers) }),
    onProgress: ({ done }) => {
      const tenth = Math.floor(done * 10);
      if (tenth > shown) process.stderr.write(`${(shown = tenth) * 10} % `);
    },
  });
  await writeFile(values.out, encodePng(photo.width, photo.height, photo.rgba));
  const s = photo.stats;
  const sec = (ms: number): string => (ms / 1000).toFixed(1).replace(".", ",");
  process.stderr.write("\n");
  console.log(
    `Foto lista: ${values.out} (${photo.width} × ${photo.height}, ${s.spp.toFixed(1)} muestras por punto)\n` +
      `Tiempo: ${sec(s.total_ms)} s (rayos ${sec(s.trace_ms)}, limpieza ${sec(s.denoise_ms)}); ` +
      `${(s.rays / 1000 / s.trace_ms).toFixed(1)} millones de rayos por segundo con ${s.workers} procesos, ` +
      `memoria máxima ${Math.round(process.resourceUsage().maxRSS / 1024)} MB`,
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
