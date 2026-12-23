import { isOf, RecognisedRoom, ScanGeometry, type SurveyResultV2 } from "@arquiagent/scan-contract";
import type { ScaleVersion } from "@arquiagent/scale-engine";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Room, ScanResult } from "./room.ts";
import { type Backend, BackendError, type Progress } from "./upload.ts";

/** What is kept of the size of a room: the version in use, and the room in millimetres. */
export interface Sized {
  version: ScaleVersion;
  result: SurveyResultV2;
}

export interface Scans extends Omit<Backend, "putPhoto"> {
  /** Leaves the room in the account, where ArquiAgent reads it. The same twice is kept once. */
  saveSize(room: Pick<Room, "id" | "scan">, sized: Sized): Promise<void>;
}

/** Another phone may take the number that was next: then it looks again. */
const TRIES = 3;
/** The number, or the id, is already there. */
const TAKEN = "23505";

interface Answer<T> {
  data: T | null;
  error: { code?: string; message: string } | null;
  status: number;
}

/**
 * The tables of `levanta` (supabase/migrations/20261223160000_levanta_scan.sql), with the person's
 * session: what they may read and write is decided by the database.
 */
export function scansOf(
  client: Pick<SupabaseClient, "auth" | "from" | "schema">,
  newId: () => string,
): Scans {
  const levanta = () => client.schema("levanta");

  const person = async (): Promise<string> => {
    const { data } = await client.auth.getSession();
    if (!data.session) throw new BackendError("session");
    return data.session.user.id;
  };
  const read = async <T>(asked: PromiseLike<Answer<T>>): Promise<T | null> => {
    const { data, error, status } = await asked;
    if (error) throw failure(error, status);
    return data;
  };
  /** "taken": there is one with that id or that number. */
  const insert = async (table: string, row: object): Promise<"done" | "taken"> => {
    const { error, status } = await levanta().from(table).insert(row);
    if (error?.code === TAKEN) return "taken";
    if (error) throw failure(error, status);
    return "done";
  };

  /** Of the room if it is already there; if not, of the person. */
  const orgFor = async (room: string, user: string): Promise<string> => {
    const there = await read<{ org_id: string }>(
      levanta().from("survey").select("org_id").eq("id", room).maybeSingle(),
    );
    if (there) return there.org_id;
    const mine = await read<{ org_id: string }[]>(
      client
        .from("membership")
        .select("org_id")
        .eq("user_id", user)
        .in("role", ["architect", "admin"])
        .order("org_id")
        .limit(1),
    );
    if (!mine?.[0]) throw new BackendError("refused", "no organisation to save it in");
    return mine[0].org_id;
  };

  /** The newest of a list that only grows, and the next one if it says something else. */
  const append = async (
    table: "scale_version" | "survey_version",
    of: { column: string; id: string },
    row: Record<string, unknown>,
  ): Promise<number> => {
    for (let attempt = 1; ; attempt++) {
      const found = await read<Record<string, unknown>[]>(
        levanta()
          .from(table)
          .select(["seq", ...Object.keys(row).filter((key) => !ONCE.has(key))].join(","))
          .eq(of.column, of.id)
          .order("seq", { ascending: false })
          .limit(1) as unknown as PromiseLike<Answer<Record<string, unknown>[]>>,
      );
      const last = found?.[0];
      const seq = Number(last?.seq ?? 0);
      if (
        last &&
        Object.entries(row).every(([key, value]) => ONCE.has(key) || same(last[key], value))
      )
        return seq;
      const put = await insert(table, { ...row, id: newId(), [of.column]: of.id, seq: seq + 1 });
      if (put === "done") return seq + 1;
      if (attempt === TRIES) throw new BackendError("network", "somebody else is saving it");
    }
  };

  return {
    async createScan({ id, scan, name, created_at, photos }) {
      const org = await orgFor(id, await person());
      const surveyed_on = dayOf(created_at);
      await insert("survey", { id, org_id: org, name, surveyed_on });
      await insert("scan", { id: scan, org_id: org, survey_id: id, photo_count: photos.length });
      return { org };
    },

    async requestModel(scan) {
      await person();
      await read(levanta().rpc("request_scan", { p_scan: scan }));
    },

    async progress(id): Promise<Progress> {
      await person();
      const scan = await read<{ status: string; error_code: string | null; job_id: string | null }>(
        levanta().from("scan").select("status,error_code,job_id").eq("id", id).maybeSingle(),
      );
      if (!scan) return { step: "failed", code: null };
      if (scan.status === "failed") return { step: "failed", code: scan.error_code };
      if (scan.status !== "ready") return { step: "shape" };

      // First the job and then what it leaves: the other way around, it could end in between.
      const job =
        scan.job_id === null
          ? null
          : await read<{ status: string }>(
              client.from("job").select("status").eq("id", scan.job_id).maybeSingle(),
            );
      const [model] =
        (await read<{ built: unknown }[]>(
          levanta()
            .from("scan_model")
            .select("built")
            .eq("scan_id", id)
            .order("created_at", { ascending: false })
            .limit(1),
        )) ?? [];
      if (!model && (job?.status === "queued" || job?.status === "running")) {
        return { step: "equipment" };
      }
      const whole = await read<{ geometry: unknown }>(
        levanta().from("scan").select("geometry").eq("id", id).maybeSingle(),
      );
      const geometry = ScanGeometry.safeParse(whole?.geometry);
      if (!geometry.success) return { step: "failed", code: "BAD_GEOMETRY" };
      return { step: "ready", result: resultOf(geometry.data, model?.built) };
    },

    async saveSize({ id, scan }, { version, result }) {
      await person();
      const mine = await read<{ org_id: string }>(
        levanta().from("scan").select("org_id").eq("id", scan).maybeSingle(),
      );
      if (!mine) throw new BackendError("refused", "the scan is not in the account");
      const { org_id } = mine;
      const { mm_per_unit, rel_error, provisional, references } = version;
      const scale_seq = await append(
        "scale_version",
        { column: "scan_id", id: scan },
        {
          org_id,
          scale_references: references,
          mm_per_unit,
          relative_error: rel_error,
          provisional,
        },
      );
      await append(
        "survey_version",
        { column: "survey_id", id },
        {
          org_id,
          schema_version: 2,
          piece: { scan_id: scan, scale_seq },
          result,
          measured_at: version.created_at,
        },
      );
    },
  };
}

/** Does not make a version different from the one before. */
const ONCE = new Set(["org_id", "measured_at"]);

/** Damaged or of another scan, what was recognised is left out: the room is good without names. */
export function resultOf(geometry: ScanGeometry, built: unknown): ScanResult {
  const room = RecognisedRoom.safeParse((built as { room?: unknown } | undefined)?.room);
  const recognised = room.success && isOf(room.data, geometry) ? room.data : null;
  const names = recognised?.names ?? {};
  return { geometry, names, sheet: null, unsized: unsizedOf(names), recognised };
}

/** Things with a maker's plate: the person may know their size, or read it there. */
const WITH_PLATE = ["el horno", "el refrigerador", "la cocina", "el lavafondos"];

function unsizedOf(names: ScanResult["names"]): string | null {
  const there = new Set(Object.values(names));
  const one = WITH_PLATE.find((name) => there.has(name));
  return one ? one.replace(/^el /, "un ").replace(/^la /, "una ") : null;
}

/** As the phone's calendar says it. */
function dayOf(moment: string): string {
  const day = new Date(moment);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
}

/** Equal once it is JSON. The database gives the keys in another order. */
function same(a: unknown, b: unknown): boolean {
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return a === b;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const [x, y] = [a, b].map((one) => Object.entries(one).filter(([, v]) => v !== undefined));
  const other = new Map(y);
  return (
    x?.length === other.size && x.every(([key, v]) => other.has(key) && same(v, other.get(key)))
  );
}

function failure({ code, message }: { code?: string; message: string }, status: number) {
  if (status === 401 || code?.startsWith("PGRST30")) return new BackendError("session", message);
  // No answer, too many at once, or the other side is down.
  if (status === 0 || status === 408 || status === 429 || status >= 500) {
    return new BackendError("network", message);
  }
  return new BackendError("refused", `${code}: ${message}`);
}
