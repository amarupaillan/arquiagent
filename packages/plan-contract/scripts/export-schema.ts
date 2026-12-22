import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import prettier from "prettier";

import { SCHEMAS } from "../src/json-schema.ts";

const schemaDir = resolve(dirname(fileURLToPath(import.meta.url)), "../schema");

export async function formatSchema(name: keyof typeof SCHEMAS): Promise<string> {
  const filepath = resolve(schemaDir, name);
  const config = await prettier.resolveConfig(filepath);
  return prettier.format(JSON.stringify(SCHEMAS[name]()), { ...config, filepath });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const name of Object.keys(SCHEMAS) as (keyof typeof SCHEMAS)[]) {
    writeFileSync(resolve(schemaDir, name), await formatSchema(name), "utf8");
    process.stdout.write(`${name}\n`);
  }
}
