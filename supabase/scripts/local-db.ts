// Arranca PostgreSQL 17 embebido (sin Docker) y aplica stub de Supabase, migraciones y semilla.
// Lo usan las pruebas (globalSetup) y el generador de tipos. Nunca apunta a un proyecto remoto.
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";

export const SUPABASE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");

const PASSWORD = "local-test-only";

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address === null || typeof address === "string") {
        reject(new Error("no se pudo reservar un puerto"));
        return;
      }
      const port = address.port;
      server.close(() => resolve(port));
    });
  });
}

export async function runSqlFile(client: pg.Client, path: string): Promise<void> {
  const text = await readFile(path, "utf8");
  await client.query(text);
}

export async function migrationFiles(): Promise<string[]> {
  const dir = join(SUPABASE_DIR, "migrations");
  const names = (await readdir(dir)).filter((n) => n.endsWith(".sql")).sort();
  return names.map((n) => join(dir, n));
}

export async function applySchema(url: string, { withSeed }: { withSeed: boolean }): Promise<void> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await runSqlFile(client, join(SUPABASE_DIR, "tests", "fixtures", "supabase-stub.sql"));
    for (const file of await migrationFiles()) {
      await runSqlFile(client, file);
    }
    if (withSeed) {
      await runSqlFile(client, join(SUPABASE_DIR, "seed.sql"));
    }
  } finally {
    await client.end();
  }
}

export interface LocalDatabase {
  url: string;
  stop(): Promise<void>;
}

export async function startLocalDatabase(): Promise<LocalDatabase> {
  const databaseDir = await mkdtemp(join(tmpdir(), "arquiagent-pg-"));
  const port = await freePort();
  const server = new EmbeddedPostgres({
    databaseDir,
    port,
    user: "postgres",
    password: PASSWORD,
    persistent: false,
  });
  await server.initialise();
  await server.start();
  await server.createDatabase("arquiagent");
  const url = `postgres://postgres:${PASSWORD}@127.0.0.1:${port}/arquiagent`;
  await applySchema(url, { withSeed: true });
  return {
    url,
    stop: async () => {
      await server.stop();
      await rm(databaseDir, { recursive: true, force: true });
    },
  };
}
