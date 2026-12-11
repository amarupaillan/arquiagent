import type { TestProject } from "vitest/node";
import { startLocalDatabase } from "../scripts/local-db.ts";
import "./helpers.ts";

// Un solo PostgreSQL embebido por ejecución; cada prueba trabaja en una transacción que se revierte.
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const db = await startLocalDatabase();
  project.provide("databaseUrl", db.url);
  return async () => {
    await db.stop();
  };
}
