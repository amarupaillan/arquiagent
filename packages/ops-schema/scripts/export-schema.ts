import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import prettier from "prettier";

import { buildOpJsonSchema } from "../src/index.ts";

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(packageDir, "../..");
const schemaPath = resolve(packageDir, "schema/op.schema.json");

export async function formatSchema(): Promise<string> {
  const json = `${JSON.stringify(buildOpJsonSchema(), null, 2)}\n`;
  const config = await prettier.resolveConfig(schemaPath);
  return prettier.format(json, { ...config, filepath: schemaPath });
}

async function main(): Promise<void> {
  writeFileSync(schemaPath, await formatSchema(), "utf8");
  process.stdout.write(`Escrito ${schemaPath}\n`);

  const result = spawnSync("uv", ["run", "python", "-m", "arquiagent_ops.codegen"], {
    cwd: repoRoot,
    stdio: "inherit",
  });
  if (result.status !== 0) {
    process.exitCode = result.status ?? 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
