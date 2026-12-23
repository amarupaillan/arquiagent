import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { seedWorld, type World } from "./fixtures.ts";
import {
  assume,
  attempt,
  connect,
  type Identity,
  INSUFFICIENT_PRIVILEGE,
  type Outcome,
  uid,
} from "./helpers.ts";

// Escaneos de Levanta v2: quién pide, quién reconstruye, y qué queda fijo.
const UNIQUE_VIOLATION = "23505";
const GONE = "23503";
const CHECK_VIOLATION = "23514";
const WRONG_STATE = "55000";
const BAD_ARGUMENT = "22023";

const GEOMETRY = '{"version": 1, "units": "scan"}';
const REFERENCES =
  '[{"id": "r1", "kind": "known", "status": "active", "label": "el mesón", "real_mm": 2400}]';

let c: pg.Client;
let w: World;

beforeAll(async () => {
  c = await connect();
});
afterAll(async () => {
  await c.end();
});
beforeEach(async () => {
  await c.query("begin");
  w = await seedWorld(c);
});
afterEach(async () => {
  await c.query("rollback");
});

const user = (id: string): Identity => ({ as: "user", uid: id });
const worker: Identity = { as: "service_role" };

/** Lee o prepara como superusuario y deja la sesión ahí. */
async function admin(sql: string, params: unknown[] = []): Promise<Record<string, unknown>[]> {
  await assume(c, { as: "superuser" });
  return (await c.query(sql, params)).rows;
}

const addScan = (id: string, org: string, survey: string, photos = 80): Promise<Outcome> =>
  attempt(
    c,
    "insert into levanta.scan (id, org_id, survey_id, photo_count) values ($1, $2, $3, $4)",
    [id, org, survey, photos],
  );
const request = (scan: string): Promise<Outcome> =>
  attempt(c, "select levanta.request_scan($1) as job", [scan]);
/** El turno de un worker: qué trabajo tomó y en qué intento. */
interface Turn {
  job: string;
  attempt: number;
}
/** El último turno de cada escaneo, el que usan start y finish si no se les pasa otro. */
const turns = new Map<string, Turn>();
const NO_TURN: Turn = { job: uid(), attempt: 1 };
const start = (scan: string, turn: Turn = turns.get(scan) ?? NO_TURN): Promise<Outcome> =>
  attempt(c, "select * from levanta.start_scan($1, $2, $3)", [scan, turn.job, turn.attempt]);
const finish = (
  scan: string,
  geometry: string | null = GEOMETRY,
  error: string | null = null,
  engine: string | null = "colmap 4.1.0",
  turn: Turn = turns.get(scan) ?? NO_TURN,
): Promise<Outcome> =>
  attempt(c, "select levanta.finish_scan($1, $2, $3, $4, $5, $6)", [
    scan,
    turn.job,
    turn.attempt,
    geometry,
    engine,
    error,
  ]);
const addScale = (
  org: string,
  scan: string,
  seq: number,
  over: { refs?: string; mm?: string; error?: string; provisional?: boolean; id?: string } = {},
): Promise<Outcome> =>
  attempt(
    c,
    `insert into levanta.scale_version
       (id, org_id, scan_id, seq, scale_references, mm_per_unit, relative_error, provisional)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      over.id ?? uid(),
      org,
      scan,
      seq,
      over.refs ?? REFERENCES,
      over.mm ?? "1250",
      over.error ?? "0.004",
      over.provisional ?? false,
    ],
  );
const saveModel = (scan: string, key = "k1", built = '{"pieces": []}'): Promise<Outcome> =>
  attempt(c, "select levanta.save_scan_model($1, $2, 'claude-opus-5-6', 0.52, $3) as id", [
    scan,
    key,
    built,
  ]);
const loadModel = (scan: string, key = "k1"): Promise<Outcome> =>
  attempt(c, "select * from levanta.load_scan_model($1, $2)", [scan, key]);
const addItem = (id: string, org: string, scan: string): Promise<Outcome> =>
  attempt(
    c,
    `insert into levanta.item (id, org_id, scan_id, box_id, kind, name, brand)
     values ($1, $2, $3, 'b1', 'equipment', 'horno combinado', 'Marca')`,
    [id, org, scan],
  );
const confirm = (item: string, product: string | null = null, name = "horno"): Promise<Outcome> =>
  attempt(c, "select levanta.confirm_item($1, $2, 'Marca', 'M-10', $3)", [item, name, product]);

/** Lo que hace la cola de cad-worker al tomar un trabajo (cada toma suma un intento) y al cerrarlo. */
async function setJob(scan: string, status: string): Promise<Turn> {
  const [row] = await admin(
    `update public.job
     set status = $2::public.job_status, attempts = attempts + ($2 = 'running')::int
     where id = (select job_id from levanta.scan where id = $1)
     returning id, attempts`,
    [scan, status],
  );
  const turn = { job: row?.id as string, attempt: row?.attempts as number };
  turns.set(scan, turn);
  return turn;
}
const scanRow = async (scan: string): Promise<Record<string, unknown> | undefined> =>
  (await admin("select * from levanta.scan where id = $1", [scan]))[0];

/** Pieza con un escaneo recién creado por el arquitecto de A. Deja la sesión en el arquitecto. */
async function scanOfA(): Promise<{ survey: string; scan: string }> {
  const survey = uid();
  const scan = uid();
  await assume(c, user(w.users.architect));
  await attempt(c, "insert into levanta.survey (id, org_id, name) values ($1, $2, 'Cocina')", [
    survey,
    w.orgA,
  ]);
  expect((await addScan(scan, w.orgA, survey)).error).toBeUndefined();
  return { survey, scan };
}
/** El mismo, pedido y tomado por el worker. Deja la sesión en el worker. */
async function claimedScan(): Promise<{ survey: string; scan: string }> {
  const made = await scanOfA();
  expect((await request(made.scan)).error).toBeUndefined();
  await setJob(made.scan, "running");
  await assume(c, worker);
  expect((await start(made.scan)).error).toBeUndefined();
  return made;
}
/** El mismo, con su geometría. Deja la sesión en el arquitecto. */
async function readyScan(): Promise<{ survey: string; scan: string }> {
  const made = await claimedScan();
  expect((await finish(made.scan)).error).toBeUndefined();
  await setJob(made.scan, "done");
  await assume(c, user(w.users.architect));
  return made;
}
async function product(org: string): Promise<string> {
  const id = uid();
  await admin("insert into public.catalog_item (id, org_id, category) values ($1, $2, 'horno')", [
    id,
    org,
  ]);
  return id;
}

describe("AC-G1 · quién ve y quién escribe", () => {
  const TABLES = ["scan", "scale_version", "scan_model", "item"];

  async function full(): Promise<{ survey: string; scan: string; item: string }> {
    const made = await readyScan();
    const item = uid();
    expect((await addScale(w.orgA, made.scan, 1)).error).toBeUndefined();
    expect((await addItem(item, w.orgA, made.scan)).error).toBeUndefined();
    await assume(c, worker);
    expect((await saveModel(made.scan)).error).toBeUndefined();
    return { ...made, item };
  }

  it.each(TABLES)("%s: la organización lee, otra no ve nada, anon no entra", async (table) => {
    await full();
    const read = `select id from levanta.${table}`;
    for (const who of [w.users.architect, w.users.admin, w.users.operator, w.users.viewer]) {
      await assume(c, user(who));
      expect((await attempt(c, read)).rowCount, table).toBe(1);
    }
    await assume(c, user(w.users.adminB));
    expect((await attempt(c, read)).rowCount).toBe(0);
    for (const nobody of [{ as: "anon" }, { as: "agent", orgId: w.orgA }] as Identity[]) {
      await assume(c, nobody);
      expect((await attempt(c, read)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    }
  });

  it("viewer y operator no crean ni piden nada", async () => {
    const { survey, scan, item } = await full();
    for (const who of [w.users.viewer, w.users.operator]) {
      await assume(c, user(who));
      for (const r of [
        await addScan(uid(), w.orgA, survey),
        await addScale(w.orgA, scan, 2),
        await addItem(uid(), w.orgA, scan),
        await request(scan),
        await confirm(item),
      ]) {
        expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
      }
      expect((await attempt(c, "delete from levanta.item")).rowCount).toBe(0);
    }
  });

  it("otra organización no crea ni cambia, y no se entera de si algo existe", async () => {
    const { survey, scan, item } = await full();
    const p = await product(w.orgB);
    await assume(c, user(w.users.adminB));
    expect((await attempt(c, "delete from levanta.item")).rowCount).toBe(0);
    // Cada intento sobre lo ajeno se repite sobre algo inventado: responde igual, salvo el id.
    const cases: [string, (id: string) => Promise<Outcome>, string, string][] = [
      ["scan en A", (id) => addScan(uid(), w.orgA, id), survey, INSUFFICIENT_PRIVILEGE],
      ["scan en B", (id) => addScan(uid(), w.orgB, id), survey, GONE],
      ["escala en A", (id) => addScale(w.orgA, id, 1), scan, INSUFFICIENT_PRIVILEGE],
      ["escala en B", (id) => addScale(w.orgB, id, 1), scan, GONE],
      ["item en A", (id) => addItem(uid(), w.orgA, id), scan, INSUFFICIENT_PRIVILEGE],
      ["item en B", (id) => addItem(uid(), w.orgB, id), scan, GONE],
      ["request_scan", request, scan, GONE],
      ["confirm_item", confirm, item, GONE],
      ["confirm_item con producto", (id) => confirm(id, p), item, GONE],
    ];
    for (const [name, act, real, code] of cases) {
      const fake = uid();
      const [a, b] = [await act(real), await act(fake)];
      expect(a.error?.code, name).toBe(code);
      expect(b.error?.code, name).toBe(code);
      expect(a.error?.message.replace(real, "·"), name).toBe(b.error?.message.replace(fake, "·"));
    }
  });

  it("nadie firma por otro ni escribe lo que pone la base", async () => {
    const { survey, scan } = await scanOfA();
    for (const [column, value] of [
      ["created_by", w.users.admin],
      ["status", "ready"],
      ["geometry", GEOMETRY],
      ["job_id", uid()],
    ]) {
      const r = await attempt(
        c,
        `insert into levanta.scan (id, org_id, survey_id, photo_count, ${column}) values ($1, $2, $3, 5, $4)`,
        [uid(), w.orgA, survey, value],
      );
      expect(r.error?.code, column).toBe(INSUFFICIENT_PRIVILEGE);
    }
    for (const column of ["confirmed_by", "confirmed_at", "catalog_item_id"]) {
      const r = await attempt(
        c,
        `insert into levanta.item (id, org_id, scan_id, kind, name, ${column}) values ($1, $2, $3, 'equipment', 'x', null)`,
        [uid(), w.orgA, scan],
      );
      expect(r.error?.code, column).toBe(INSUFFICIENT_PRIVILEGE);
    }
  });

  it("nadie lee el costo desde la app", async () => {
    await full();
    for (const who of Object.values(w.users)) {
      await assume(c, user(who));
      for (const columns of ["cost_usd", "*"]) {
        const r = await attempt(c, `select ${columns} from levanta.scan_model`);
        expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
      }
    }
    const views = await admin(
      "select table_name from information_schema.views where table_schema = 'levanta'",
    );
    expect(views).toEqual([]);
  });
});

describe("AC-G2 · pedir la reconstrucción", () => {
  it("architect y admin crean un solo trabajo, y repetir devuelve el mismo", async () => {
    const { survey, scan } = await scanOfA();
    const first = await request(scan);
    expect(first.error).toBeUndefined();
    await assume(c, user(w.users.admin));
    expect((await request(scan)).rows).toEqual(first.rows);
    const jobs = await admin(
      "select id, org_id, project_id, status, payload from public.job where type = 'scan.reconstruct' and org_id = $1",
      [w.orgA],
    );
    expect(jobs).toEqual([
      {
        id: first.rows[0]?.job,
        org_id: w.orgA,
        project_id: null,
        status: "queued",
        payload: { org_id: w.orgA, survey_id: survey, scan_id: scan },
      },
    ]);
    expect(await scanRow(scan)).toMatchObject({ status: "queued", job_id: first.rows[0]?.job });
  });

  it("pedirlo cuando ya está listo no hace otro trabajo", async () => {
    const { scan } = await readyScan();
    const before = await scanRow(scan);
    await assume(c, user(w.users.architect));
    expect((await request(scan)).rows).toEqual([{ job: before?.job_id }]);
    expect(await scanRow(scan)).toEqual(before);
  });

  it("después de fallar se puede pedir de nuevo, con un trabajo nuevo", async () => {
    const { scan } = await claimedScan();
    expect((await finish(scan, null, "FEW_PHOTOS")).error).toBeUndefined();
    const failed = await scanRow(scan);
    expect(failed).toMatchObject({ status: "failed", error_code: "FEW_PHOTOS", geometry: null });
    await assume(c, user(w.users.architect));
    const again = await request(scan);
    expect(again.rows[0]?.job).not.toBe(failed?.job_id);
    expect(await scanRow(scan)).toMatchObject({ status: "queued", error_code: null });
  });

  it("si la cola da por perdido el trabajo, el escaneo no queda esperando", async () => {
    for (const [status, code] of [
      ["failed", "JOB_FAILED"],
      ["cancelled", "JOB_CANCELLED"],
      ["done", "JOB_WITHOUT_RESULT"],
    ] as const) {
      const { scan } = await claimedScan();
      await setJob(scan, status);
      expect(await scanRow(scan)).toMatchObject({ status: "failed", error_code: code });
    }
  });

  it("el cierre de la cola no pisa el código que dejó el worker, ni un escaneo listo", async () => {
    const bad = await claimedScan();
    await finish(bad.scan, null, "FEW_PHOTOS");
    await setJob(bad.scan, "failed");
    expect((await scanRow(bad.scan))?.error_code).toBe("FEW_PHOTOS");
    const good = await claimedScan();
    await finish(good.scan);
    await setJob(good.scan, "failed");
    expect((await scanRow(good.scan))?.status).toBe("ready");
  });

  it("nadie crea a mano un trabajo de reconstrucción; los otros siguen igual", async () => {
    const { survey, scan } = await scanOfA();
    const byHand = (type: string): Promise<Outcome> =>
      attempt(c, "insert into public.job (org_id, type, payload) values ($1, $2, $3)", [
        w.orgA,
        type,
        JSON.stringify({ org_id: w.orgA, survey_id: survey, scan_id: scan }),
      ]);
    for (const who of [w.users.operator, w.users.admin]) {
      await assume(c, user(who));
      expect((await byHand("scan.reconstruct")).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
      expect((await byHand("cad.export")).error).toBeUndefined();
    }
    await assume(c, user(w.users.architect));
    expect((await byHand("cad.export")).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    await assume(c, { as: "agent", orgId: w.orgA });
    expect((await byHand("scan.reconstruct")).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });
});

describe("AC-G2 · dos a la vez, con conexiones de verdad", () => {
  // Fuera de la transacción de cada prueba: se guarda, y se borra al final.
  const [org, person, survey, scan] = [uid(), uid(), uid(), uid()];
  let one: pg.Client;
  let two: pg.Client;

  beforeAll(async () => {
    [one, two] = [await connect(), await connect()];
    // Si una regla se rompe, la prueba falla en segundos en vez de quedar esperando un bloqueo.
    for (const client of [one, two]) await client.query("set lock_timeout = '5s'");
    await one.query("insert into auth.users (id) values ($1)", [person]);
    await one.query("insert into public.org (id, name) values ($1, 'Dos a la vez')", [org]);
    await one.query(
      "insert into public.membership (org_id, user_id, role) values ($1, $2, 'architect')",
      [org, person],
    );
    await one.query("insert into levanta.survey (id, org_id, name) values ($1, $2, 'Cocina')", [
      survey,
      org,
    ]);
    await one.query(
      "insert into levanta.scan (id, org_id, survey_id, photo_count) values ($1, $2, $3, 80)",
      [scan, org, survey],
    );
  });
  afterEach(async () => {
    await Promise.all([one.query("rollback"), two.query("rollback")]);
  });
  afterAll(async () => {
    await one.query("delete from levanta.survey where org_id = $1", [org]);
    await one.query("delete from public.job where org_id = $1", [org]);
    await one.query("delete from public.membership where org_id = $1", [org]);
    await one.query("delete from public.org where id = $1", [org]);
    await one.query("delete from auth.users where id = $1", [person]);
    await Promise.all([one.end(), two.end()]);
  });

  const waiting = async (): Promise<void> => {
    await expect
      .poll(async () => {
        const r = await c.query(
          "select 1 from pg_stat_activity where pid = $1 and wait_event_type = 'Lock'",
          [(two as unknown as { processID: number }).processID],
        );
        return r.rowCount;
      })
      .toBe(1);
  };

  it("dos pedidos simultáneos dan un solo trabajo", async () => {
    for (const client of [one, two]) {
      await client.query("begin");
      await assume(client, user(person));
    }
    const first = await one.query("select levanta.request_scan($1) as job", [scan]);
    const second = two.query("select levanta.request_scan($1) as job", [scan]);
    await waiting();
    await one.query("commit");
    expect((await second).rows).toEqual(first.rows);
    await two.query("commit");
    const jobs = await c.query("select 1 from public.job where org_id = $1", [org]);
    expect(jobs.rowCount).toBe(1);
  });

  it("borrar la pieza mientras se pide no deja un trabajo suelto", async () => {
    await one.query("update public.job set status = 'failed' where org_id = $1", [org]);
    for (const client of [one, two]) {
      await client.query("begin");
      await assume(client, user(person));
    }
    await one.query("select levanta.request_scan($1)", [scan]);
    const removal = two.query("update levanta.survey set deleted_at = now() where id = $1", [
      survey,
    ]);
    await waiting();
    await one.query("commit");
    await removal;
    await two.query("commit");
    const live = await c.query(
      "select 1 from public.job where org_id = $1 and status in ('queued', 'running')",
      [org],
    );
    expect(live.rowCount).toBe(0);
    expect((await c.query("select 1 from levanta.scan where id = $1", [scan])).rowCount).toBe(0);
  });
});

describe("AC-G3 · solo el worker reconstruye", () => {
  it("una persona no llama a las funciones del worker ni toca el escaneo", async () => {
    const { scan } = await claimedScan();
    for (const who of [w.users.architect, w.users.admin, w.users.operator]) {
      await assume(c, user(who));
      for (const r of [
        await start(scan),
        await finish(scan),
        await saveModel(scan),
        await loadModel(scan),
        await attempt(c, "update levanta.scan set geometry = $1", [GEOMETRY]),
        await attempt(c, "update levanta.scan set status = 'ready'"),
        await attempt(c, "update levanta.scan set photo_count = 1"),
        await attempt(c, "delete from levanta.scan"),
        await attempt(
          c,
          `insert into levanta.scan_model (org_id, scan_id, cache_key, model, built)
           values ($1, $2, 'k', 'm', '{}')`,
          [w.orgA, scan],
        ),
      ]) {
        expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
      }
    }
    for (const nobody of [{ as: "anon" }, { as: "agent", orgId: w.orgA }] as Identity[]) {
      await assume(c, nobody);
      expect((await start(scan)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
      expect((await finish(scan)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
      expect((await loadModel(scan)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
      expect((await request(scan)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    }
  });

  it("el worker entra solo por las funciones", async () => {
    const { scan } = await claimedScan();
    expect((await attempt(c, "select 1 from levanta.scan")).error?.code).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
    expect((await request(scan)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("start_scan dice de quién es y cuántas fotos esperar", async () => {
    const { survey, scan } = await claimedScan();
    expect((await start(scan)).rows).toEqual([
      { org_id: w.orgA, survey_id: survey, photo_count: 80, status: "running" },
    ]);
  });

  it("sin un trabajo tomado de la cola no parte ni termina", async () => {
    const { scan } = await scanOfA();
    await assume(c, worker);
    expect((await start(scan)).error?.code).toBe(WRONG_STATE);
    await assume(c, user(w.users.architect));
    const job = (await request(scan)).rows[0]?.job as string;
    await assume(c, worker);
    expect((await start(scan, { job, attempt: 0 })).error?.code).toBe(WRONG_STATE); // nadie lo tomó
    const turn = await setJob(scan, "running");
    await assume(c, worker);
    expect((await finish(scan)).error?.code).toBe(WRONG_STATE); // tomado, sin partir
    for (const wrong of [
      { ...turn, job: uid() },
      { ...turn, attempt: turn.attempt + 1 },
      { job: null, attempt: null } as unknown as Turn,
    ]) {
      expect((await start(scan, wrong)).error?.code).toBe(WRONG_STATE);
    }
    expect((await start(scan)).error).toBeUndefined();
    await setJob(scan, "queued"); // la cola lo devolvió para reintentar
    await assume(c, worker);
    expect((await finish(scan)).error?.code).toBe(WRONG_STATE);
    expect((await start(uid())).error?.code).toBe(GONE);
    expect((await finish(uid())).error?.code).toBe(GONE);
  });

  const liveJobs = async (): Promise<number> =>
    (
      await admin(
        `select 1 from public.job
         where org_id = $1 and type = 'scan.reconstruct' and status in ('queued', 'running')`,
        [w.orgA],
      )
    ).length;

  it("si otro worker retomó el trabajo, el atrasado no lo cierra ni pierde lo bueno", async () => {
    const { scan } = await claimedScan();
    const late = turns.get(scan);
    await setJob(scan, "running"); // venció el plazo y otro lo tomó: segundo intento
    await assume(c, worker);
    expect((await start(scan)).error).toBeUndefined();
    expect((await start(scan, late)).error?.code).toBe(WRONG_STATE);
    expect((await finish(scan, null, "FEW_PHOTOS", null, late)).error?.code).toBe(WRONG_STATE);
    expect((await finish(scan, GEOMETRY, null, "viejo", late)).error?.code).toBe(WRONG_STATE);
    // Pedirlo de nuevo sigue dando el mismo trabajo, y el resultado bueno entra.
    await assume(c, user(w.users.architect));
    await request(scan);
    expect(await liveJobs()).toBe(1);
    await assume(c, worker);
    expect((await finish(scan)).error).toBeUndefined();
    expect((await finish(scan, null, "FEW_PHOTOS", null, late)).error?.code).toBe(WRONG_STATE);
    expect(await scanRow(scan)).toMatchObject({ status: "ready", engine: "colmap 4.1.0" });
  });

  it("un turno vivo sirve solo para su propio escaneo", async () => {
    const [one, two] = [await claimedScan(), await claimedScan()];
    const other = turns.get(two.scan);
    expect((await start(one.scan, other)).error?.code).toBe(WRONG_STATE);
    expect((await finish(one.scan, GEOMETRY, null, "x", other)).error?.code).toBe(WRONG_STATE);
    expect((await scanRow(one.scan))?.status).toBe("running");
  });

  it("si se canceló y se pidió de nuevo, el worker del trabajo viejo no toca el nuevo", async () => {
    const { scan } = await claimedScan();
    const late = turns.get(scan);
    await setJob(scan, "cancelled");
    await assume(c, user(w.users.architect));
    expect((await request(scan)).error).toBeUndefined();
    const turn = await setJob(scan, "running");
    expect(turn.job).not.toBe(late?.job);
    expect(turn.attempt).toBe(late?.attempt); // mismo número de intento: decide el trabajo
    await assume(c, worker);
    expect((await start(scan)).error).toBeUndefined();
    expect((await start(scan, late)).error?.code).toBe(WRONG_STATE);
    expect((await finish(scan, null, "FEW_PHOTOS", null, late)).error?.code).toBe(WRONG_STATE);
    expect(await liveJobs()).toBe(1);
    await assume(c, worker);
    expect((await finish(scan)).error).toBeUndefined();
    expect((await scanRow(scan))?.status).toBe("ready");
  });

  it("termina con geometría o con un código, no con los dos ni con ninguno", async () => {
    const { scan } = await claimedScan();
    expect((await finish(scan, null, null)).error?.code).toBe(BAD_ARGUMENT);
    expect((await finish(scan, GEOMETRY, "FEW_PHOTOS")).error?.code).toBe(BAD_ARGUMENT);
    expect((await finish(scan, GEOMETRY, null, null)).error?.code).toBe(CHECK_VIOLATION);
    expect((await finish(scan, null, "una frase con datos")).error?.code).toBe(CHECK_VIOLATION);
    expect((await finish(scan)).error).toBeUndefined();
    expect(await scanRow(scan)).toMatchObject({
      status: "ready",
      geometry: { version: 1, units: "scan" },
      engine: "colmap 4.1.0",
      error_code: null,
    });
  });
});

describe("AC-G4 · topes, y lo guardado no cambia", () => {
  const big = (bytes: number): string => JSON.stringify({ x: "a".repeat(bytes) });

  it("la geometría tiene tope, es un objeto, y una segunda vez no la pisa", async () => {
    const { scan } = await claimedScan();
    expect((await finish(scan, "[]")).error?.code).toBe(CHECK_VIOLATION);
    expect((await finish(scan, "null")).error?.code).toBe(CHECK_VIOLATION);
    expect((await finish(scan, big(2_097_152))).error?.code).toBe(CHECK_VIOLATION);
    expect((await finish(scan, big(2_000_000))).error).toBeUndefined();
    const saved = await scanRow(scan);
    // El worker se cortó después de guardar y otro repite el trabajo.
    await assume(c, worker);
    expect((await start(scan)).rows[0]?.status).toBe("ready");
    expect((await finish(scan)).error).toBeUndefined();
    expect((await finish(scan, null, "FEW_PHOTOS")).error).toBeUndefined();
    expect(await scanRow(scan)).toEqual(saved);
  });

  it("lo armado se guarda una vez por clave; repetir devuelve lo primero", async () => {
    const { scan } = await readyScan();
    await assume(c, worker);
    expect((await saveModel(scan, "k1", "[]")).error?.code).toBe(CHECK_VIOLATION);
    expect((await saveModel(scan, "k1", big(1_048_576))).error?.code).toBe(CHECK_VIOLATION);
    const first = await saveModel(scan, "k1", '{"pieces": [1]}');
    expect(first.error).toBeUndefined();
    expect((await saveModel(scan, "k1", '{"pieces": [2]}')).rows).toEqual(first.rows);
    expect((await saveModel(scan, "k2")).rows).not.toEqual(first.rows);
    await assume(c, user(w.users.architect));
    const r = await attempt(
      c,
      "select model, built from levanta.scan_model where scan_id = $1 and cache_key = 'k1'",
      [scan],
    );
    expect(r.rows).toEqual([{ model: "claude-opus-5-6", built: { pieces: [1] } }]);
  });

  it("el worker lee la geometría y lo ya armado, así un reintento no paga de nuevo", async () => {
    const { scan } = await readyScan();
    const geometry = { version: 1, units: "scan" };
    await assume(c, worker);
    expect((await loadModel(scan)).rows).toEqual([{ geometry, built: null }]);
    await saveModel(scan, "k1", '{"pieces": [1]}');
    expect((await loadModel(scan)).rows).toEqual([{ geometry, built: { pieces: [1] } }]);
    expect((await loadModel(scan, "k2")).rows).toEqual([{ geometry, built: null }]);
  });

  it("no hay modelo sin geometría", async () => {
    const { scan } = await claimedScan();
    expect((await loadModel(scan)).error?.code).toBe(WRONG_STATE);
    expect((await loadModel(uid())).error?.code).toBe(GONE);
    expect((await saveModel(scan)).error?.code).toBe(WRONG_STATE);
    expect((await saveModel(uid())).error?.code).toBe(GONE);
  });

  it("la escala entra solo con el número que sigue y no se cambia", async () => {
    const { scan } = await readyScan();
    expect((await addScale(w.orgA, scan, 2)).error?.code).toBe(CHECK_VIOLATION);
    expect((await addScale(w.orgA, scan, 1)).error).toBeUndefined();
    await assume(c, user(w.users.admin));
    expect((await addScale(w.orgA, scan, 1)).error?.code).toBe(UNIQUE_VIOLATION);
    expect((await addScale(w.orgA, scan, 2)).error).toBeUndefined();
    for (const sql of [
      "update levanta.scale_version set mm_per_unit = 1",
      "delete from levanta.scale_version",
    ]) {
      expect((await attempt(c, sql)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    }
  });

  it("no hay escala sin geometría", async () => {
    const { scan } = await scanOfA();
    expect((await addScale(w.orgA, scan, 1)).error?.code).toBe(WRONG_STATE);
  });

  it("la escala trae números posibles, y sin una referencia real es provisional", async () => {
    const { scan } = await readyScan();
    const only = (kind?: string, status = "active"): string =>
      JSON.stringify([{ id: "r", kind, status }]);
    for (const over of [
      { mm: "0" },
      { mm: "NaN" },
      { mm: "Infinity" },
      { error: "-0.1" },
      { error: "NaN" },
      { refs: "{}" },
      { refs: "[]" },
      { refs: only("typical") },
      { refs: only("ceiling") },
      { refs: only("inventada") },
      { refs: only() },
      { refs: only("laser", "proposed") },
      { refs: only("laser", "rejected") },
      { refs: JSON.stringify([{ id: "r", kind: "known", label: "a".repeat(70_000) }]) },
    ]) {
      const r = await addScale(w.orgA, scan, 1, over);
      expect(r.error?.code, JSON.stringify(over).slice(0, 80)).toBe(CHECK_VIOLATION);
    }
    const real = ["laser", "tape", "lidar", "known", "spec_sheet", "marker_sheet"];
    for (const [i, kind] of real.entries()) {
      expect(
        (await addScale(w.orgA, scan, i + 1, { refs: only(kind) })).error,
        kind,
      ).toBeUndefined();
    }
    const ok = await addScale(w.orgA, scan, 7, { refs: only("typical"), provisional: true });
    expect(ok.error).toBeUndefined();
  });

  it("la cantidad de fotos es creíble y reintentar el envío no duplica", async () => {
    const { survey, scan } = await scanOfA();
    for (const n of [0, 401]) {
      expect((await addScan(uid(), w.orgA, survey, n)).error?.code).toBe(CHECK_VIOLATION);
    }
    const again = await attempt(
      c,
      `insert into levanta.scan (id, org_id, survey_id, photo_count) values ($1, $2, $3, 80)
       on conflict (id) do nothing`,
      [scan, w.orgA, survey],
    );
    expect([again.error, again.rowCount]).toEqual([undefined, 0]);
  });
});

describe("AC-G5 · confirmar un equipo", () => {
  async function itemOfA(): Promise<string> {
    const { scan } = await readyScan();
    const item = uid();
    expect((await addItem(item, w.orgA, scan)).error).toBeUndefined();
    return item;
  }
  const itemRow = async (item: string): Promise<Record<string, unknown> | undefined> =>
    (await admin("select * from levanta.item where id = $1", [item]))[0];

  it("nace sin confirmar; confirmar guarda quién, y el producto entra en el mismo paso", async () => {
    const item = await itemOfA();
    expect(await itemRow(item)).toMatchObject({
      confirmed_by: null,
      confirmed_at: null,
      catalog_item_id: null,
    });
    const p = await product(w.orgA);
    await assume(c, user(w.users.architect));
    expect((await confirm(item, p, "abatidor")).error).toBeUndefined();
    expect(await itemRow(item)).toMatchObject({
      name: "abatidor",
      model: "M-10",
      confirmed_by: w.users.architect,
      catalog_item_id: p,
    });
  });

  it("un producto ajeno o inventado se rechaza igual, y no deja nada confirmado", async () => {
    const item = await itemOfA();
    const [foreign, fake] = [await product(w.orgB), uid()];
    await assume(c, user(w.users.architect));
    const [a, b] = [await confirm(item, foreign), await confirm(item, fake)];
    expect([a.error?.code, b.error?.code]).toEqual([GONE, GONE]);
    expect(a.error?.message).toBe(b.error?.message);
    expect((await itemRow(item))?.confirmed_at).toBeNull();
  });

  it("no se cambia por otro camino, y ni la base acepta un producto sin confirmar", async () => {
    await itemOfA();
    const p = await product(w.orgA);
    await assume(c, user(w.users.architect));
    for (const set of ["name = 'x'", "confirmed_at = now()", `catalog_item_id = '${p}'`]) {
      expect((await attempt(c, `update levanta.item set ${set}`)).error?.code, set).toBe(
        INSUFFICIENT_PRIVILEGE,
      );
    }
    await assume(c, { as: "superuser" });
    const forced = await attempt(c, "update levanta.item set catalog_item_id = $1", [p]);
    expect(forced.error?.code).toBe(CHECK_VIOLATION);
  });

  it("año, serie y fuente están apagados: la app no los escribe, y un año sin fuente no entra", async () => {
    const item = await itemOfA();
    const { scan } = await readyScan();
    await assume(c, user(w.users.architect));
    for (const [column, value] of [
      ["serial_number", "E11SH"],
      ["made_year", 2019],
      ["year_source", "plate"],
    ] as const) {
      const added = await attempt(
        c,
        `insert into levanta.item (id, org_id, scan_id, kind, name, ${column}) values ($1, $2, $3, 'equipment', 'x', $4)`,
        [uid(), w.orgA, scan, value],
      );
      expect(added.error?.code, column).toBe(INSUFFICIENT_PRIVILEGE);
      const changed = await attempt(c, `update levanta.item set ${column} = $1`, [value]);
      expect(changed.error?.code, column).toBe(INSUFFICIENT_PRIVILEGE);
    }
    await assume(c, { as: "superuser" });
    const put = (year: number | null, source: string | null): Promise<Outcome> =>
      attempt(c, "update levanta.item set made_year = $1, year_source = $2 where id = $3", [
        year,
        source,
        item,
      ]);
    for (const [year, source] of [
      [2019, null],
      [null, "plate"],
      [2019, "por la forma"],
      [1200, "plate"],
    ] as const) {
      expect((await put(year, source)).error?.code, `${year} ${source}`).toBe(CHECK_VIOLATION);
    }
    expect((await put(2019, "plate")).error).toBeUndefined();
    expect((await put(2019, "https://ejemplo.cl/series")).error).toBeUndefined();
  });

  it("borrar la cuenta o el producto en borrador no se traba ni borra el equipo", async () => {
    const item = await itemOfA();
    const p = await product(w.orgA);
    await assume(c, user(w.users.architect));
    await confirm(item, p);
    expect(
      (await attempt(c, "delete from public.catalog_item where id = $1", [p])).error,
    ).toBeUndefined();
    await admin("delete from public.membership where user_id = $1", [w.users.architect]);
    await admin("delete from auth.users where id = $1", [w.users.architect]);
    const left = await itemRow(item);
    expect(left).toMatchObject({ confirmed_by: null, catalog_item_id: null, created_by: null });
    expect(left?.confirmed_at).not.toBeNull();
  });

  it("architect y admin quitan un equipo que no era", async () => {
    await itemOfA();
    expect((await attempt(c, "delete from levanta.item")).rowCount).toBe(1);
  });
});

describe("AC-G6 · borrar la pieza", () => {
  const remove = (survey: string): Promise<Outcome> =>
    attempt(c, "update levanta.survey set deleted_at = now() where id = $1", [survey]);

  it("borra escaneos, escalas, modelos y equipos", async () => {
    const { survey, scan } = await readyScan();
    await addScale(w.orgA, scan, 1);
    await addItem(uid(), w.orgA, scan);
    await assume(c, worker);
    await saveModel(scan);
    await assume(c, user(w.users.architect));
    expect((await remove(survey)).rowCount).toBe(1);
    for (const table of ["scan", "scale_version", "scan_model", "item"]) {
      const left = await admin(`select 1 from levanta.${table} where org_id = $1`, [w.orgA]);
      expect(left, table).toEqual([]);
    }
    await assume(c, user(w.users.architect));
    expect((await addScan(uid(), w.orgA, survey)).error?.code).toBe(GONE);
  });

  it("anula el trabajo en cola o en curso, y el worker ya no puede guardar", async () => {
    for (const status of ["queued", "running"]) {
      const { survey, scan } = await scanOfA();
      const job = (await request(scan)).rows[0]?.job;
      await setJob(scan, status);
      if (status === "running") {
        await assume(c, worker);
        await start(scan);
      }
      await assume(c, user(w.users.architect));
      expect((await remove(survey)).error).toBeUndefined();
      const [row] = await admin("select status, finished_at from public.job where id = $1", [job]);
      expect(row?.status).toBe("cancelled");
      expect(row?.finished_at).not.toBeNull();
      await assume(c, worker);
      expect((await start(scan)).error?.code).toBe(GONE);
      expect((await finish(scan)).error?.code).toBe(GONE);
    }
  });

  it("no toca los trabajos de otra pieza ni los que ya terminaron", async () => {
    const other = await scanOfA();
    await request(other.scan);
    const done = await readyScan();
    await remove(done.survey);
    const jobs = await admin(
      "select status from public.job where type = 'scan.reconstruct' and org_id = $1 order by status::text",
      [w.orgA],
    );
    expect(jobs.map((j) => j.status)).toEqual(["done", "queued"]);
  });
});

describe("AC-G7 · archivos", () => {
  const GLB = "model/gltf-binary";
  const put = (name: string, mimetype: string): Promise<Outcome> =>
    attempt(
      c,
      "insert into storage.objects (bucket_id, name, metadata) values ('levanta', $1, $2)",
      [name, JSON.stringify({ mimetype })],
    );

  it("el bucket acepta GLB además de lo que ya aceptaba", async () => {
    const [bucket] = await admin(
      "select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'levanta'",
    );
    expect(bucket).toEqual({
      public: false,
      file_size_limit: "52428800",
      allowed_mime_types: [
        "image/jpeg",
        "image/png",
        "image/heic",
        "application/pdf",
        "application/dxf",
        "image/vnd.dxf",
        "model/obj",
        "model/vnd.usdz+zip",
        GLB,
      ],
    });
  });

  it("el GLB lo sube el servidor; una persona, solo lo de antes", async () => {
    const { survey, scan } = await scanOfA();
    const dir = `${w.orgA}/${survey}`;
    expect((await put(`${dir}/${scan}-001.jpg`, "image/jpeg")).error).toBeUndefined();
    for (const [name, type] of [
      [`${scan}.glb`, GLB],
      [`${scan}.GLB`, "image/jpeg"],
      [`${scan}.jpg`, GLB],
    ] as const) {
      expect((await put(`${dir}/${name}`, type)).error?.code, name).toBe(INSUFFICIENT_PRIVILEGE);
    }
    await assume(c, worker);
    expect((await put(`${dir}/${scan}.glb`, GLB)).error).toBeUndefined();
    await assume(c, user(w.users.viewer));
    const seen = await attempt(c, "select name from storage.objects where bucket_id = 'levanta'");
    expect(seen.rowCount).toBe(2);
  });
});
