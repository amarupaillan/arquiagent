/**
 * What model-worker runs after a scan. It gets no address and no key of the database or the store:
 * only a folder with `geometry.json` and the photos, by the name they have in it.
 *
 *   node scripts/recognise.ts key <folder>          → key.json: { cache_key }
 *   node scripts/recognise.ts run <folder> <org>    → out.json: { recognised, stopped }, and calls.json
 *
 * `run` asks Opus through the subscription of Claude Code, 1 to 3 calls: the photos leave the
 * computer. Whether that may be done is decided in the worker (SCAN_AI), which is off.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  ANTHROPIC_PRICES,
  type CallRecord,
  createClaudeCliProvider,
  createMeteredAi,
} from "@arquiagent/ai-adapter";
import { ScanGeometry } from "@arquiagent/scan-contract";
import { keyOf, recognise } from "../src/index.ts";

const [mode, folder, orgId] = process.argv.slice(2);
if (!folder || !(mode === "key" || (mode === "run" && orgId))) {
  console.error("Uso: node scripts/recognise.ts key <carpeta> | run <carpeta> <organización>");
  process.exit(2);
}
const save = (name: string, value: unknown) =>
  writeFileSync(join(folder, name), JSON.stringify(value), { mode: 0o600 });

const geometry = ScanGeometry.parse(
  JSON.parse(readFileSync(join(folder, "geometry.json"), "utf8")),
);
const photos = geometry.photos
  .filter(({ key, file }) => key && existsSync(join(folder, file)))
  .map(({ id, file }) => ({ id, bytes: new Uint8Array(readFileSync(join(folder, file))) }));

if (mode === "key") save("key.json", { cache_key: keyOf({ geometry, photos }) });
else {
  const calls: CallRecord[] = [];
  // Written after each call, so that one that was made is counted even if what follows fails.
  const record = (entry: CallRecord) => {
    calls.push(entry);
    save("calls.json", calls);
  };
  const ai = createMeteredAi({
    provider: createClaudeCliProvider({ timeoutMs: 600_000 }),
    prices: ANTHROPIC_PRICES,
    sink: { record },
  });
  const outDir = join(folder, "3d");
  save(
    "out.json",
    await recognise({ geometry, photos, outDir }, { ai, meta: { orgId: orgId ?? "" } }),
  );
}
