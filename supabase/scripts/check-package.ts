// Ensaya supabase/paquete/ en un PostgreSQL local. Nunca se conecta a un proyecto remoto.
// Uso: node supabase/scripts/check-package.ts [--cli]
// La base local parte con lo mismo aplicado que la alojada, y corre como `postgres` sin superusuario.
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import { buildPackage, buildStage, PACKAGE_DIR, PACKAGES, STAGES } from "./build-package.ts";
import { SUPABASE_DIR } from "./local-db.ts";

const MIGRATIONS = join(SUPABASE_DIR, "migrations");
const files = (await readdir(MIGRATIONS)).filter((n) => n.endsWith(".sql")).sort();
const text = (name: string): Promise<string> => readFile(join(PACKAGE_DIR, name), "utf8");
const [applySql, undoSql, trashSql, untrashSql, quoteSql, unquoteSql, tagsSql, untagsSql] =
  await Promise.all([
    text("aplicar.sql"),
    text("deshacer.sql"),
    text("papelera-aplicar.sql"),
    text("papelera-deshacer.sql"),
    text("cotizacion-aplicar.sql"),
    text("cotizacion-deshacer.sql"),
    text("etiquetas-aplicar.sql"),
    text("etiquetas-deshacer.sql"),
  ]);
const [stageSql, unstageSql] = await Promise.all([
  text("etapa-0-aplicar.sql"),
  text("etapa-0-deshacer.sql"),
]);
const [accountsSql, dropAccountsSql] = await Promise.all([
  text("proveedores-aplicar.sql"),
  text("proveedores-deshacer.sql"),
]);
const [foldersSql, dropFoldersSql] = await Promise.all([
  text("proyectos-aplicar.sql"),
  text("proyectos-deshacer.sql"),
]);
const LAST_APPLIED = PACKAGES[0]!.after;

const probe = createServer().listen(0, "127.0.0.1");
await new Promise((r) => probe.once("listening", r));
const port = (probe.address() as AddressInfo).port;
await new Promise((r) => probe.close(r));
const work = await mkdtemp(join(tmpdir(), "arquiagent-package-"));
const server = new EmbeddedPostgres({
  databaseDir: join(work, "pg"),
  port,
  user: "supabase_admin",
  password: "local",
  persistent: false,
  onLog: () => undefined,
  onError: () => undefined,
});
const url = (db: string, user = "postgres"): string =>
  `postgres://${user}:local@127.0.0.1:${port}/${db}`;

let failures = 0;
function check(name: string, ok: boolean, detail = ""): void {
  if (!ok) failures++;
  console.log(`${ok ? "OK   " : "FALLA"} ${name}${detail && !ok ? ` · ${detail}` : ""}`);
}
async function open(db: string, user?: string): Promise<pg.Client> {
  const c = new pg.Client({ connectionString: url(db, user) });
  c.on("error", () => undefined);
  await c.connect();
  return c;
}
/** El mensaje de error, o "" si salió bien. Deja la conexión fuera de la transacción fallida. */
async function run(c: pg.Client, sql: string): Promise<string> {
  try {
    await c.query(sql);
    return "";
  } catch (e) {
    await c.query("rollback");
    return (e as Error).message;
  }
}

// Todo lo que define forma y permisos, sin columnas borradas ni el orden interno.
const OURS = "('public','private','storage','auth','levanta')";
const CATALOG = `
  select 'col '||a.attrelid::regclass||'.'||a.attname||' '||format_type(a.atttypid,a.atttypmod)||' '||a.attnotnull||' '||coalesce(pg_get_expr(d.adbin,d.adrelid),'')||' '||coalesce((select string_agg(x::text,',' order by x::text) from unnest(a.attacl) x),'') as x
    from pg_attribute a join pg_class c on c.oid=a.attrelid left join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum
    where a.attnum>0 and not a.attisdropped and c.relkind in ('r','v') and c.relnamespace::regnamespace::text in ${OURS}
  union all select 'rel '||oid::regclass||' '||relrowsecurity||' '||coalesce((select string_agg(x::text,',' order by x::text) from unnest(relacl) x),'') from pg_class where relkind in ('r','v','i') and relnamespace::regnamespace::text in ${OURS}
  union all select 'con '||conrelid::regclass||' '||conname||' '||pg_get_constraintdef(oid) from pg_constraint where conrelid<>0 and connamespace::regnamespace::text in ${OURS}
  union all select 'pol '||schemaname||'.'||tablename||' '||policyname||' '||roles::text||' '||cmd||' '||coalesce(qual,'')||' '||coalesce(with_check,'') from pg_policies
  union all select 'fun '||oid::regprocedure||' '||md5(pg_get_functiondef(oid))||' '||coalesce(proacl::text,'') from pg_proc where pronamespace::regnamespace::text in ${OURS}
  union all select 'trg '||tgrelid::regclass||' '||pg_get_triggerdef(oid) from pg_trigger where not tgisinternal
  union all select 'bkt '||id||' '||public||' '||coalesce(file_size_limit::text,'-')||' '||coalesce((select string_agg(x, ',' order by x) from unnest(allowed_mime_types) x),'-') from storage.buckets
  union all select 'nsp '||nspname||' '||coalesce(nspacl::text,'') from pg_namespace where nspname in ${OURS}
  union all select 'mig '||version||' '||name from supabase_migrations.schema_migrations
  order by 1`;
const catalog = async (c: pg.Client): Promise<string[]> =>
  (await c.query<{ x: string }>(CATALOG)).rows.map((r) => r.x);
const data = async (c: pg.Client): Promise<string> =>
  (
    await c.query<{ h: string }>(`select md5(string_agg(t, '|' order by t)) h from (
      select (to_jsonb(p) - array['trashed_at', 'trashed_by', 'folder_id'])::text t from public.project p union all select r::text from public.revision r
      union all select m::text from public.membership m union all select u::text from auth.users u
      union all select o::text from storage.objects o) q`)
  ).rows[0]!.h;
const diff = (a: string[], b: string[]): string =>
  [...a.filter((x) => !b.includes(x)), ...b.filter((x) => !a.includes(x))].join(" ; ");

const dropBucket = async (db: string): Promise<void> => {
  const admin = await open(db, "supabase_admin");
  await admin.query("delete from storage.buckets where id = 'levanta'");
  await admin.end();
};

async function applyAndUndo(db: string): Promise<void> {
  const c = await open(db);
  const [before, rows] = [await catalog(c), await data(c)];
  const applied = await run(c, applySql);
  check("el paquete se aplica entero", applied === "", applied);
  const after = await catalog(c);
  check("los planos, personas y archivos quedan iguales", (await data(c)) === rows);
  const lost = before.filter((x) => !after.includes(x));
  console.log(`      lo que ya existía y cambió:\n        ${lost.join("\n        ")}`);
  const again = await run(c, applySql);
  check("pegarlo dos veces no hace nada", again.includes("ya esté aplicado"), again);
  check("  y la base sigue igual", diff(after, await catalog(c)) === "");

  const withBucket = await run(c, undoSql);
  check("deshacer pide borrar antes el bucket", withBucket.includes("bucket"), withBucket);
  await dropBucket(db);
  await c.query(
    "insert into levanta.survey (id, org_id, name) select gen_random_uuid(), id, 'p' from public.org limit 1",
  );
  const withData = await run(c, undoSql);
  check("deshacer se niega si hay datos nuevos", withData.includes("se perderían"), withData);
  const undone = await run(c, undoSql.replace("discard = 'no'", "discard = 'si'"));
  check("deshacer funciona", undone === "", undone);
  const back = diff(before, await catalog(c));
  check("al deshacer queda exactamente como antes", back === "" && (await data(c)) === rows, back);
  await c.end();
}

/** La papelera, encima del paquete anterior. */
async function trash(db: string, early: string): Promise<void> {
  const e = await open(early);
  const tooSoon = await run(e, trashSql);
  check("papelera: antes de aplicar.sql se niega", tooSoon.includes("falta aplicar"), tooSoon);
  await e.end();

  const [c, busy] = [await open(db), await open(db)];
  const [before, rows] = [await catalog(c), await data(c)];
  const notYet = await run(c, untrashSql);
  check("papelera: deshacerla sin aplicarla se niega", notYet.includes("no está aplicada"), notYet);
  await busy.query("begin; lock table public.project in access share mode");
  const locked = await run(c, trashSql);
  await busy.query("rollback");
  check("papelera: con la app ocupada falla a los 5 s", locked.includes("lock timeout"), locked);
  check("  y no deja nada a medias", diff(before, await catalog(c)) === "");

  const applied = await run(c, trashSql);
  check("papelera: se aplica entera", applied === "", applied);
  const after = await catalog(c);
  check("  los planos, personas y archivos quedan iguales", (await data(c)) === rows);
  const lost = before.filter((x) => !after.includes(x));
  check(
    "  de lo que ya existía solo cambia la guarda del arquitecto",
    lost.length === 1 && lost[0]!.startsWith("fun private.guard_architect_project_update()"),
    lost.join(" ; "),
  );
  const again = await run(c, trashSql);
  check("papelera: pegarla dos veces no hace nada", again.includes("ya está aplicada"), again);
  const wrongOrder = await run(c, undoSql);
  check("deshacer.sql espera a la papelera", wrongOrder.includes("posteriores"), wrongOrder);
  check("  y la base sigue igual", diff(after, await catalog(c)) === "");

  await c.query(
    "update public.project set trashed_at = now() where id in (select id from public.project limit 2)",
  );
  const undone = await c.query(untrashSql).then(
    (r) => (r as unknown as pg.QueryResult<{ resultado: string }>[]).at(-1)!.rows[0]!.resultado,
    (cause: Error) => cause.message,
  );
  check(
    "papelera: se deshace y cuenta los planos",
    undone.includes("; 2 planos volvieron"),
    undone,
  );
  const back = diff(before, await catalog(c));
  check("  queda exactamente como antes", back === "" && (await data(c)) === rows, back);
  const reapplied = await run(c, trashSql);
  check("  y se puede aplicar de nuevo", reapplied === "", reapplied);
  await Promise.all([c.end(), busy.end()]);
}

/** Uno de marca ya confirmado, y uno sin fuente. */
async function products(c: pg.Client): Promise<void> {
  await c.query(`insert into public.catalog_item (org_id, category, brand, source_key, source_url)
    select id, 'horno', 'Unox', 'web:https://www.unox.com/x', 'https://www.unox.com/x' from public.org limit 1`);
  await c.query(
    "insert into public.catalog_item (org_id, category) select id, 'otro' from public.org limit 1",
  );
  await c.query("alter table public.catalog_item disable trigger user");
  await c.query(`update public.catalog_item set status = 'confirmed', confirmed_by = (select id from auth.users limit 1)
    where brand = 'Unox'`);
  await c.query("alter table public.catalog_item enable trigger user");
}

/** La cotización, encima de la papelera. */
async function quote(db: string): Promise<void> {
  const c = await open(db);
  const tooSoon = await run(c, quoteSql);
  check("cotización: antes de la papelera se niega", tooSoon.includes("falta aplicar"), tooSoon);
  await run(c, trashSql);
  const before = await catalog(c);
  const applied = await run(c, quoteSql);
  check("cotización: se aplica entera", applied === "", applied);
  const again = await run(c, quoteSql);
  check("cotización: pegarla dos veces no hace nada", again.includes("ya está aplicada"), again);
  const undone = await run(c, unquoteSql);
  check("cotización: se deshace", undone === "", undone);
  const back = diff(before, await catalog(c));
  check("  queda exactamente como antes", back === "", back);
  await c.end();
}

/** Los tres cambios de la etapa 0 en un solo archivo. */
async function stage(db: string, partial: string): Promise<void> {
  const c = await open(db);
  const tooSoon = await run(c, stageSql);
  check(
    "etapa 0: sin la papelera se niega y dice qué falta",
    tooSoon.includes("papelera-aplicar.sql"),
    tooSoon,
  );
  await run(c, trashSql);
  await products(c);
  const [before, rows] = [await catalog(c), await data(c)];
  const early = await run(c, unstageSql);
  check("etapa 0: deshacerla sin aplicarla se niega", early.includes("no está aplicada"), early);
  const applied = await run(c, stageSql);
  check("etapa 0: se aplica entera", applied === "", applied);
  const after = await catalog(c);
  const lost = before.filter((x) => !after.includes(x));
  check(
    "  de lo que ya existía solo cambia la lista de tipos de archivo",
    lost.length === 1 && lost[0]!.startsWith("bkt sources"),
    lost.join(" ; "),
  );
  check("  los planos, personas y archivos quedan iguales", (await data(c)) === rows);
  const again = await run(c, stageSql);
  check("etapa 0: se puede pegar dos veces", again === "", again);
  check(
    "  y la base sigue igual",
    diff(after, await catalog(c)) === "" && (await data(c)) === rows,
  );

  // Con una parte ya aplicada por su paquete suelto, llega a lo mismo.
  const p = await open(partial);
  await run(p, trashSql);
  await run(p, quoteSql);
  const rest = await run(p, stageSql);
  check("etapa 0: con la cotización ya aplicada pone lo que falta", rest === "", rest);
  const same = diff(after, await catalog(p));
  check("  y queda la misma base", same === "", same);
  await p.query(
    "insert into supabase_migrations.schema_migrations (version, name) values ('20991231000000', 'x')",
  );
  const newer = await run(p, stageSql);
  check("etapa 0: en una base más nueva se niega", newer.includes("no conoce"), newer);
  await p.end();

  await c.query(`insert into public.catalog_item (org_id, category, name, source_key, dims_mm, component)
    select id, 'repisa', 'Repisa', 'own:1', '{"w":1,"d":1,"h":1}', '{"parts":{}}' from public.org limit 1`);
  const loses = await run(c, unstageSql);
  check("etapa 0: deshacer se niega si se pierden partes", loses.includes("se perderían"), loses);
  await c.query("delete from public.catalog_item where source_key = 'own:1'");
  const undone = await run(c, unstageSql);
  check("etapa 0: se deshace", undone === "", undone);
  const back = diff(before, await catalog(c));
  check("  queda exactamente como antes", back === "" && (await data(c)) === rows, back);
  const reapplied = await run(c, stageSql);
  check("  y se puede aplicar de nuevo", reapplied === "", reapplied);
  await c.end();
}

/** Las cuentas de proveedores, encima de la etapa 0. */
async function suppliers(db: string): Promise<void> {
  const c = await open(db);
  await run(c, trashSql);
  const tooSoon = await run(c, accountsSql);
  check("proveedores: sin la etapa 0 se niega", tooSoon.includes("etapa-0-aplicar.sql"), tooSoon);
  await run(c, stageSql);
  const [before, rows] = [await catalog(c), await data(c)];
  const early = await run(c, dropAccountsSql);
  check("proveedores: deshacer sin aplicar se niega", early.includes("no están aplicadas"), early);
  const applied = await run(c, accountsSql);
  check("proveedores: se aplica entero", applied === "", applied);
  const after = await catalog(c);
  check(
    "  lo que ya existía no cambia",
    before.every((x) => after.includes(x)) && (await data(c)) === rows,
  );
  const again = await run(c, accountsSql);
  check("proveedores: se puede pegar dos veces", again === "", again);
  check("  y la base sigue igual", diff(after, await catalog(c)) === "");
  const order = await run(c, unstageSql);
  check("proveedores: la etapa 0 no se deshace antes", order.includes("posteriores"), order);
  await c.query(`insert into public.source_allowlist (org_id, domain, name)
    select id, 'marca.test', 'Marca' from public.org limit 1`);
  await c.query(`insert into public.supplier_account (org_id, user_id, site, permission)
    select l.org_id, u.id, l.domain, 'Permiso escrito de la marca'
    from public.source_allowlist l, (select id from auth.users limit 1) u where l.domain = 'marca.test'`);
  const kept = await run(c, accountsSql);
  const { rows: accounts } = await c.query("select 1 from public.supplier_account");
  check(
    "proveedores: pegarlo de nuevo no borra cuentas",
    kept === "" && accounts.length === 1,
    kept,
  );
  const loses = await run(c, dropAccountsSql);
  check("proveedores: no se pierden permisos de marcas", loses.includes("se perderían"), loses);
  await c.query("update public.supplier_account set permission = null");
  const undone = await run(c, dropAccountsSql);
  check("proveedores: se deshace también con cuentas", undone === "", undone);
  await c.query("delete from public.source_allowlist where domain = 'marca.test'");
  const back = diff(before, await catalog(c));
  check("  queda exactamente como antes", back === "" && (await data(c)) === rows, back);
  await c.end();
}

/** Los proyectos, encima de todo lo anterior. */
async function folders(db: string): Promise<void> {
  const c = await open(db);
  await run(c, trashSql);
  await run(c, stageSql);
  const tooSoon = await run(c, foldersSql);
  check(
    "proyectos: sin lo anterior se niega",
    tooSoon.includes("proveedores-aplicar.sql"),
    tooSoon,
  );
  await run(c, accountsSql);
  const [before, rows] = [await catalog(c), await data(c)];
  const early = await run(c, dropFoldersSql);
  check("proyectos: deshacer sin aplicar se niega", early.includes("no están aplicados"), early);
  const applied = await run(c, foldersSql);
  check("proyectos: se aplican enteros", applied === "", applied);
  const after = await catalog(c);
  // La guarda del arquitecto se reemplaza a propósito: ahora también deja mover planos.
  const lost = before.filter((x) => !after.includes(x));
  check(
    "  lo único que cambia de lo que había es esa guarda",
    lost.every((x) => x.includes("guard_architect_project_update")) && (await data(c)) === rows,
    lost.join(" | "),
  );
  const again = await run(c, foldersSql);
  check("proyectos: se pueden pegar dos veces", again === "", again);
  await c.query(
    `insert into public.folder (org_id, name) select id, 'Local' from public.org limit 1`,
  );
  await c.query(
    `update public.project p set folder_id = f.id from public.folder f where p.org_id = f.org_id`,
  );
  const undone = await run(c, dropFoldersSql);
  check("proyectos: se deshacen también con planos adentro", undone === "", undone);
  // El bucket se queda: Supabase no deja borrarlo por SQL, y sin sus políticas nadie lo lee.
  const now = (await catalog(c)).filter((x) => !x.startsWith("bkt documents "));
  const back = diff(before, now);
  check("  queda como antes, sin perder planos", back === "" && (await data(c)) === rows, back);
  const reapplied = await run(c, foldersSql);
  check("  y se pueden aplicar de nuevo", reapplied === "", reapplied);
  await c.end();
}

/** Las etiquetas de la librería, encima de la papelera y la cotización ya aplicadas. */
async function tags(db: string): Promise<void> {
  const c = await open(db);
  const tooSoon = await run(c, tagsSql);
  check("etiquetas: antes de la cotización se niega", tooSoon.includes("falta aplicar"), tooSoon);
  await run(c, trashSql);
  await run(c, quoteSql);
  await products(c);
  const [before, rows] = [await catalog(c), await data(c)];
  const applied = await run(c, tagsSql);
  check(
    "etiquetas: se aplican enteras, también con productos confirmados",
    applied === "",
    applied,
  );
  const after = await catalog(c);
  check(
    "  lo que ya existía no cambia",
    before.every((x) => after.includes(x)),
  );
  check("  los planos, personas y archivos quedan iguales", (await data(c)) === rows);
  const { rows: found } = await c.query<{ category: string; tag: string }>(
    "select category, tag from public.catalog_item where category in ('horno', 'otro') order by 1",
  );
  const seen = found.map(({ category, tag }) => `${category}:${tag}`).join();
  check("  cada producto recibe la suya", seen === "horno:certified,otro:file", seen);
  const again = await run(c, tagsSql);
  check("etiquetas: pegarlas dos veces no hace nada", again.includes("ya están aplicadas"), again);
  await c.query(`insert into public.catalog_item (org_id, category, name, source_key, dims_mm, component)
    select id, 'repisa', 'Repisa', 'own:1', '{"w":1,"d":1,"h":1}', '{"parts":{}}' from public.org limit 1`);
  const loses = await run(c, untagsSql);
  check("etiquetas: deshacer se niega si se pierden partes", loses.includes("se perderían"), loses);
  await c.query("delete from public.catalog_item where source_key = 'own:1'");
  const undone = await run(c, untagsSql);
  check("etiquetas: se deshacen", undone === "", undone);
  const back = diff(before, await catalog(c));
  check("  queda exactamente como antes", back === "", back);
  await c.end();
}

async function interrupted(db: string): Promise<void> {
  const [c, busy] = [await open(db), await open(db)];
  const before = await catalog(c);
  await busy.query("begin; lock table public.revision in access share mode");
  await busy.query("lock table public.source_allowlist in access share mode");
  const e = await run(c, applySql);
  await busy.query("rollback");
  check("con la app ocupada falla a los 5 s", e.includes("lock timeout"), e);
  check("  y no deja nada a medias", diff(before, await catalog(c)) === "");
  await c.query("delete from supabase_migrations.schema_migrations where version = $1", [
    LAST_APPLIED,
  ]);
  const other = await run(c, applySql);
  check("en una base distinta se niega", other.includes("no está como se esperaba"), other);
  await Promise.all([c.end(), busy.end()]);
}

function supabase(args: string[]): Promise<{ ok: boolean; out: string }> {
  const env = { ...process.env, SUPABASE_ACCESS_TOKEN: "" };
  return new Promise((resolve) => {
    execFile("supabase", args, { timeout: 40_000, env }, (e, out, err) =>
      resolve({ ok: !e, out: `${out}${err}`.replace(/\s+/g, " ").slice(0, 300) }),
    );
  });
}
/** Todo por el CLI deja la misma base que los paquetes, y después el CLI no encuentra nada pendiente. */
async function cli(byCli: string, byPackage: string): Promise<void> {
  const dir = join(work, "project");
  await mkdir(join(dir, "supabase"), { recursive: true });
  await cp(MIGRATIONS, join(dir, "supabase", "migrations"), { recursive: true });
  await writeFile(
    join(dir, "supabase", "config.toml"),
    'project_id = "x"\n[db]\nmajor_version = 17\n',
  );
  const push = (db: string, ...extra: string[]): ReturnType<typeof supabase> =>
    supabase([
      "db",
      "push",
      `--remote=${url(db)}?sslmode=disable`,
      "--workdir",
      dir,
      "--skip-vault",
      "--yes",
      ...extra,
    ]);
  const p = await open(byPackage);
  await run(p, applySql);
  await run(p, trashSql);
  await run(p, stageSql);
  await run(p, accountsSql);
  await run(p, foldersSql);
  const expected = await catalog(p);
  await p.end();
  const [pushed, dry] = await Promise.all([push(byCli), push(byPackage, "--dry-run")]);
  check("el CLI también las aplica", pushed.ok, pushed.out);
  check(
    "después de los paquetes, el CLI no ve nada pendiente",
    dry.ok && dry.out.includes('"upToDate":true'),
    dry.out,
  );
  const c = await open(byCli);
  const result = await catalog(c);
  await c.end();
  check(
    "los paquetes y el CLI dejan la misma base",
    diff(expected, result) === "",
    diff(expected, result),
  );
}

try {
  for (const p of PACKAGES)
    check(
      `${p.apply} está al día con las migraciones`,
      (await readFile(join(PACKAGE_DIR, p.apply), "utf8")) === (await buildPackage(p)),
    );
  for (const s of STAGES)
    check(
      `${s.apply} está al día con las migraciones`,
      (await text(s.apply)) === (await buildStage(s)),
    );
  const last = [...PACKAGES, ...STAGES]
    .map((p) => p.until)
    .sort()
    .at(-1)!;
  const rest = files.filter((f) => f.slice(0, 14) > last);
  check("ninguna migración queda fuera de los paquetes", rest.length === 0, rest.join(", "));
  await server.initialise();
  await server.start();
  const root = await open("postgres", "supabase_admin");
  await root.query(
    "create role postgres login password 'local' nosuperuser createdb createrole bypassrls",
  );
  await root.query("create database base owner postgres");
  await root.end();
  const admin = await open("base", "supabase_admin");
  await admin.query(
    await readFile(join(SUPABASE_DIR, "tests", "fixtures", "supabase-stub.sql"), "utf8"),
  );
  // En la nube, supautils deja que postgres cree políticas en storage.objects; aquí, porque es el dueño.
  // El borrado directo de buckets está bloqueado, igual que en la nube.
  await admin.query(`
    alter table storage.objects owner to postgres;
    grant usage, create on schema auth, storage to postgres;
    grant all on all tables in schema auth, storage to postgres;
    grant anon, authenticated, service_role to postgres;
    alter schema public owner to postgres;
    create function storage.protect_delete() returns trigger language plpgsql as $$
    begin
      if current_user = 'postgres' then raise exception 'Direct deletion from storage tables is not allowed'; end if;
      return null;
    end $$;
    create trigger protect_buckets_delete before delete on storage.buckets
      for each statement execute function storage.protect_delete();`);
  await admin.end();

  const base = await open("base");
  await base.query(`create schema supabase_migrations;
    create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text)`);
  for (const f of files.filter((n) => n.slice(0, 14) <= LAST_APPLIED)) {
    await base.query(await readFile(join(MIGRATIONS, f), "utf8"));
    await base.query(
      "insert into supabase_migrations.schema_migrations (version, name) values ($1, $2)",
      [f.slice(0, 14), f.slice(15, -4)],
    );
  }
  await base.query(`
    insert into auth.users (id, email) select gen_random_uuid(), g||'@test.invalid' from generate_series(1, 3) g;
    insert into public.org (name) values ('A'), ('B');
    insert into public.membership (org_id, user_id, role) select (select id from public.org where name = 'A'), id, 'architect' from auth.users;
    insert into public.project (org_id, name) select id, 'Plano '||g from public.org, generate_series(1, 28) g where org.name = 'B';
    insert into public.revision (org_id, project_id, kind, seq, doc) select org_id, id, 'plan', s, '{}' from public.project, generate_series(1, 3) s limit 75;
    insert into storage.objects (bucket_id, name) select 'sources', id||'/'||g||'.jpg' from public.org, generate_series(1, 27) g where org.name = 'B';`);
  await base.end();
  const root2 = await open("postgres", "supabase_admin");
  for (const n of ["a", "b", "c", "d", "early", "packaged"])
    await root2.query(`create database ${n} template base owner postgres`);
  const packaged = await open("packaged");
  await packaged.query(applySql);
  await packaged.end();
  await root2.query("create database e template packaged owner postgres");
  for (const n of ["f", "g", "h", "i", "j", "k"])
    await root2.query(`create database ${n} template packaged owner postgres`);
  await root2.end();

  await Promise.all([
    applyAndUndo("a"),
    interrupted("b"),
    trash("e", "early"),
    tags("f"),
    quote("g"),
    stage("h", "i"),
    suppliers("j"),
    folders("k"),
    process.argv.includes("--cli") ? cli("c", "d") : undefined,
  ]);
} finally {
  await server.stop();
  await rm(work, { recursive: true, force: true });
}
console.log(failures ? `${failures} comprobaciones fallaron` : "Todo en orden");
process.exitCode = failures ? 1 : 0;
