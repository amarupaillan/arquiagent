// Ensaya las migraciones pendientes en un PostgreSQL local. Nunca se conecta a un proyecto remoto.
// Uso: node supabase/scripts/check-pending-migrations.ts <ruta a 20261222110000_library.sql> [--cli]
// Parte de una base con las 9 aplicadas y datos con la forma de la alojada (28 planos, 75 versiones).
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import { SUPABASE_DIR } from "./local-db.ts";

const libraryPath = process.argv[2];
if (!libraryPath) throw new Error("falta la ruta de la migración de la librería");
const withCli = process.argv.includes("--cli");
const MIGRATIONS = join(SUPABASE_DIR, "migrations");
const all = (await readdir(MIGRATIONS)).filter((n) => n.endsWith(".sql")).sort();
const base = all.filter((n) => n < "20261222").map((n) => join(MIGRATIONS, n));
const levanta = all.filter((n) => n.includes("levanta")).map((n) => join(MIGRATIONS, n));
const library = [libraryPath];

const probe = createServer().listen(0, "127.0.0.1");
await new Promise((r) => probe.once("listening", r));
const port = (probe.address() as AddressInfo).port;
await new Promise((r) => probe.close(r));
const work = await mkdtemp(join(tmpdir(), "arquiagent-pending-"));
const server = new EmbeddedPostgres({
  databaseDir: join(work, "pg"),
  port,
  user: "postgres",
  password: "local",
  persistent: false,
  onLog: () => {},
  onError: () => {},
});
const url = (db: string) => `postgres://postgres:local@127.0.0.1:${port}/${db}`;
let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "OK   " : "FALLA"} ${name}${detail ? ` · ${detail}` : ""}`);
}
async function open(db: string) {
  const c = new pg.Client({ connectionString: url(db) });
  c.on("error", () => {});
  await c.connect();
  return c;
}
async function apply(c: pg.Client, files: string[]) {
  for (const f of files) {
    const text = await readFile(f, "utf8");
    await c.query(text);
    const [version, ...name] = basename(f, ".sql").split("_");
    await c.query("insert into supabase_migrations.schema_migrations values ($1, $2, $3)", [
      version,
      [text],
      name.join("_"),
    ]);
  }
}
const error = async (p: Promise<unknown>) =>
  p.then(
    () => "",
    (e: Error) => e.message,
  );

// Todo lo que define permisos y forma. Sin columnas borradas ni el orden interno.
const CATALOG = `
  select 'col '||a.attrelid::regclass||'.'||a.attname||' '||format_type(a.atttypid,a.atttypmod)||' '||a.attnotnull||' '||coalesce(pg_get_expr(d.adbin,d.adrelid),'')||' '||coalesce((select string_agg(x::text,',' order by x::text) from unnest(a.attacl) x),'') as x
    from pg_attribute a join pg_class c on c.oid=a.attrelid left join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum
    where a.attnum>0 and not a.attisdropped and c.relkind in ('r','v') and c.relnamespace::regnamespace::text in ('public','private','storage','auth','levanta')
  union all select 'rel '||oid::regclass||' '||relrowsecurity||' '||coalesce((select string_agg(x::text,',' order by x::text) from unnest(relacl) x),'') from pg_class where relkind in ('r','v','i') and relnamespace::regnamespace::text in ('public','private','storage','auth','levanta')
  union all select 'con '||conrelid::regclass||' '||conname||' '||pg_get_constraintdef(oid) from pg_constraint where conrelid<>0 and connamespace::regnamespace::text in ('public','private','storage','auth','levanta')
  union all select 'pol '||schemaname||'.'||tablename||' '||policyname||' '||roles::text||' '||cmd||' '||coalesce(qual,'')||' '||coalesce(with_check,'') from pg_policies
  union all select 'fun '||oid::regprocedure||' '||md5(pg_get_functiondef(oid))||' '||coalesce(proacl::text,'') from pg_proc where pronamespace::regnamespace::text in ('public','private','storage','auth','levanta')
  union all select 'trg '||tgrelid::regclass||' '||pg_get_triggerdef(oid) from pg_trigger where not tgisinternal
  union all select 'bkt '||id||' '||public||' '||coalesce(file_size_limit::text,'-')||' '||coalesce(allowed_mime_types::text,'-') from storage.buckets
  union all select 'nsp '||nspname||' '||coalesce(nspacl::text,'') from pg_namespace where nspname in ('public','private','storage','auth','levanta')
  union all select 'mig '||version from supabase_migrations.schema_migrations
  order by 1`;
const catalog = async (c: pg.Client) => (await c.query(CATALOG)).rows.map((r) => r.x as string);
const DATA = `select md5(string_agg(t, '|' order by t)) h, count(*)::int n from (
  select p::text t from public.project p union all select r::text from public.revision r
  union all select i::text from public.intent i union all select m::text from public.membership m
  union all select l::text from public.learned_note l union all select o::text from storage.objects o) q`;
const data = async (c: pg.Client) => JSON.stringify((await c.query(DATA)).rows[0]);
const missing = (from: string[], to: string[]) => from.filter((x) => !to.includes(x));

const ORG = "11111111-1111-4111-8111-111111111111";
const [ADMIN, ARCHITECT] = [
  "22222222-2222-4222-8222-222222222222",
  "33333333-3333-4333-8333-333333333333",
];

async function scenario(name: string, steps: string[][], undo: string[]) {
  const c = await open(name);
  const [before, rows] = [await catalog(c), await data(c)];
  for (const files of steps) {
    const e = await error(apply(c, files));
    check(`${name}: aplica ${files.map((f) => basename(f).slice(0, 14)).join(", ")}`, e === "", e);
  }
  const after = await catalog(c);
  check(`${name}: los datos quedan iguales`, (await data(c)) === rows);
  console.log(
    `      ${name}: lo existente que cambió: ${missing(before, after).join(" ; ") || "nada"}`,
  );
  await c.query("delete from storage.buckets where id = 'levanta'");
  for (const file of undo) {
    const sql = await readFile(join(SUPABASE_DIR, "scripts", "rollback", file), "utf8");
    const e = await error(c.query(`begin; ${sql}; commit;`));
    check(`${name}: deshace ${file}`, e === "", e);
  }
  const back = await catalog(c);
  const diff = [...missing(before, back), ...missing(back, before)];
  check(
    `${name}: al deshacer queda como antes`,
    diff.length === 0 && (await data(c)) === rows,
    diff.join(" ; "),
  );
  await c.end();
  return after;
}

// Borrar la cuenta de quien creó un producto que después confirmó otra persona.
async function deleteCreator(db: string, withLibrary: boolean) {
  const c = await open(db);
  if (withLibrary) await apply(c, library);
  const creator = "44444444-4444-4444-8444-444444444444";
  await c.query("insert into auth.users (id, email) values ($1, 'c@test.invalid')", [creator]);
  await c.query("begin");
  await c.query("select set_config('request.jwt.claims', $1, true)", [
    JSON.stringify({ sub: ADMIN }),
  ]);
  await c.query(
    withLibrary
      ? `insert into public.catalog_item (org_id, category, created_by) values ('${ORG}', 'horno', '${creator}')`
      : `insert into public.catalog_item (org_id, category) values ('${ORG}', 'horno')`,
  );
  await c.query("update public.catalog_item set status = 'confirmed', confirmed_by = $1", [ADMIN]);
  await c.query("commit");
  const e = await error(c.query("delete from auth.users where id = $1", [creator]));
  await c.end();
  return e;
}

function supabase(args: string[], timeout: number) {
  return new Promise<{ code: number; out: string }>((resolve) => {
    execFile(
      "supabase",
      args,
      { timeout, env: { ...process.env, SUPABASE_ACCESS_TOKEN: "" } },
      (e, so, se) => resolve({ code: e ? 1 : 0, out: `${so}${se}`.replace(/\s+/g, " ") }),
    );
  });
}
async function cliProject(name: string, files: string[]) {
  const dir = join(work, name);
  await mkdir(join(dir, "supabase", "migrations"), { recursive: true });
  await writeFile(
    join(dir, "supabase", "config.toml"),
    `project_id = "${name}"\n[db]\nmajor_version = 17\n`,
  );
  for (const f of files) await cp(f, join(dir, "supabase", "migrations", basename(f)));
  return dir;
}
const push = (dir: string, db: string, ...extra: string[]) =>
  supabase(
    [
      "db",
      "push",
      `--remote=${url(db)}?sslmode=disable`,
      "--workdir",
      dir,
      "--skip-vault",
      "--yes",
      ...extra,
    ],
    30_000,
  );

try {
  await server.initialise();
  await server.start();
  await server.createDatabase("base");
  const b = await open("base");
  await b.query(
    await readFile(join(SUPABASE_DIR, "tests", "fixtures", "supabase-stub.sql"), "utf8"),
  );
  await b.query(
    "create schema supabase_migrations; create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text)",
  );
  await apply(b, base);
  await b.query(`
    insert into auth.users (id, email) values ('${ADMIN}', 'a@test.invalid'), ('${ARCHITECT}', 'b@test.invalid');
    insert into public.org (id, name) values ('${ORG}', 'Org');
    insert into public.membership (org_id, user_id, role) values ('${ORG}', '${ADMIN}', 'admin'), ('${ORG}', '${ARCHITECT}', 'architect');
    insert into public.project (org_id, name, created_by) select '${ORG}', 'Plano '||g, '${ARCHITECT}' from generate_series(1, 28) g;
    insert into public.revision (org_id, project_id, kind, seq, doc, created_by)
      select p.org_id, p.id, 'plan', s, '{}', '${ARCHITECT}' from public.project p, generate_series(1, 3) s limit 75;
    insert into storage.objects (bucket_id, name) select 'sources', '${ORG}/'||g||'.jpg' from generate_series(1, 27) g;`);
  await b.end();
  const names = [
    "levanta_library",
    "library_levanta",
    "only_library",
    "del_before",
    "del_after",
    "cli",
    "cli_lock",
  ];
  const root = await open("postgres");
  for (const n of names) await root.query(`create database ${n} template base`);
  await root.end();

  const undoL = "20261222100000_levanta.down.sql";
  const undoB = "20261222110000_library.down.sql";
  const [x, y, , d0, d1] = await Promise.all([
    scenario("levanta_library", [levanta, library], [undoB, undoL]),
    scenario("library_levanta", [library, levanta], [undoL, undoB]),
    scenario("only_library", [library], [undoB]),
    deleteCreator("del_before", false),
    deleteCreator("del_after", true),
    withCli ? cliChecks() : undefined,
  ]);
  check("los dos órdenes dejan la misma base", JSON.stringify(x) === JSON.stringify(y));
  check("hoy: se puede borrar la cuenta de quien creó un producto confirmado", d0 === "", d0);
  check("con la librería: se puede borrar esa cuenta", d1 === "", d1);
} finally {
  await server.stop();
  await rm(work, { recursive: true, force: true });
}

async function cliChecks() {
  const onlyLibrary = await cliProject("onlylibrary", [...base, ...library]);
  const four = await cliProject("four", [...base, ...levanta, ...library]);

  // Con una tabla ocupada: tiene que fallar a los 5 s y no dejar nada a medias.
  const busy = await open("cli_lock");
  await busy.query("begin; lock table public.source_allowlist in access share mode");
  const t0 = Date.now();
  const locked = await push(onlyLibrary, "cli_lock");
  const seconds = (Date.now() - t0) / 1000;
  await busy.query("rollback");
  const left = (
    await busy.query(
      "select to_regclass('public.library_search') t, exists (select 1 from information_schema.columns where table_name='catalog_item' and column_name='family') f",
    )
  ).rows[0];
  await busy.end();
  check(
    "CLI con tabla ocupada: falla sin esperar de más",
    locked.code !== 0 && seconds < 20,
    `${seconds.toFixed(1)} s · ${locked.out.slice(0, 220)}`,
  );
  check("CLI con tabla ocupada: no queda a medias", !left.t && !left.f, JSON.stringify(left));

  const first = await push(onlyLibrary, "cli");
  check("CLI: librería primero", first.code === 0, first.out.slice(0, 220));
  const late = await push(four, "cli");
  console.log(
    `      CLI: Levanta después, sin --include-all: código ${late.code} · ${late.out.slice(0, 420)}`,
  );
  const dry = await push(four, "cli", "--include-all", "--dry-run");
  console.log(`      CLI: ensayo con --include-all: código ${dry.code} · ${dry.out.slice(0, 420)}`);
  const included = await push(four, "cli", "--include-all");
  check("CLI: Levanta después, con --include-all", included.code === 0, included.out.slice(0, 220));
}
console.log(failures ? `${failures} comprobaciones fallaron` : "Todo en orden");
process.exitCode = failures ? 1 : 0;
