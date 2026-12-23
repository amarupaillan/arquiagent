import { writeFile } from "node:fs/promises";
import { schemas } from "../src/json-schema.ts";

for (const [name, schema] of Object.entries(schemas())) {
  const file = new URL(`../schema/${name}.schema.json`, import.meta.url);
  await writeFile(file, `${JSON.stringify(schema, null, 2)}\n`);
}
