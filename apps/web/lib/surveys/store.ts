import "server-only";

import type { Member } from "../auth/session";
import type { Json } from "../database.types";
import { type Db, PlanError } from "../plans/store";
import { planFromSurvey } from "./convert";
import { type AnyResult, readResult } from "./result.ts";
import { NEEDS_REAL_MEASURE } from "./words.ts";

export interface Survey {
  id: string;
  name: string;
  projectName: string | null;
  /** Día en que se midió, o en que llegó. */
  measuredAt: string;
  /** Lo último que se subió. null: la pieza existe, pero todavía no llega nada medido. */
  latest: {
    id: string;
    seq: number;
    /** null: no llegó, o no se entiende (`sent`). */
    result: AnyResult | null;
    sent: boolean;
  } | null;
  /** Los planos que salieron de esta pieza, del más nuevo al más antiguo. */
  plans: Array<{ planId: string; versionId: string; seq: number }>;
}

export type Surveys =
  | { state: "ready"; surveys: Survey[] }
  /** Las tablas están, pero la API no las muestra (Settings > API > Exposed schemas). */
  | { state: "off" };

const MAX_SURVEYS = 100;
/** PostgREST: el esquema no está entre los visibles. */
const NOT_EXPOSED = "PGRST106";

interface SurveyRow {
  id: string;
  name: string | null;
  project_name: string | null;
  created_at: string;
  survey_version: Array<{
    id: string;
    seq: number;
    schema_version: number;
    result: unknown;
    measured_at: string;
  }>;
}
interface LinkRow {
  project_id: string;
  survey_version_id: string;
  survey_version: { survey_id: string; seq: number } | null;
}

/** Las piezas medidas de la organización, de la más nueva a la más antigua. `only`: una sola. */
export async function listSurveys(db: Db, orgId: string, only?: string): Promise<Surveys> {
  const levanta = db.schema("levanta");
  const all = levanta
    .from("survey")
    .select(
      "id, name, project_name, created_at, survey_version(id, seq, schema_version, result, measured_at)",
    )
    .eq("org_id", orgId)
    .is("deleted_at", null);
  const [surveys, links] = await Promise.all([
    (only === undefined ? all : all.eq("id", only))
      .order("created_at", { ascending: false })
      .order("seq", { referencedTable: "survey_version", ascending: false })
      .limit(MAX_SURVEYS)
      .limit(1, { referencedTable: "survey_version" })
      .overrideTypes<SurveyRow[], { merge: false }>(),
    levanta
      .from("plan_link")
      .select("project_id, survey_version_id, survey_version(survey_id, seq)")
      .eq("org_id", orgId)
      .order("created_at", { ascending: false })
      .overrideTypes<LinkRow[], { merge: false }>(),
  ]);
  const error = surveys.error ?? links.error;
  if (error?.code === NOT_EXPOSED) return { state: "off" };
  if (error || !surveys.data || !links.data) {
    throw new PlanError(503, "DB_UNAVAILABLE", "No pude cargar los levantamientos.");
  }
  const linkRows = links.data;
  return {
    state: "ready",
    surveys: surveys.data.map((row) => {
      const [version] = row.survey_version;
      return {
        id: row.id,
        name: row.name ?? "Pieza sin nombre",
        projectName: row.project_name?.trim() || null,
        measuredAt: dateOr(version?.measured_at, row.created_at),
        latest: version
          ? {
              id: version.id,
              seq: version.seq,
              result: readResult(version.result, version.schema_version),
              sent: version.result !== null,
            }
          : null,
        plans: linkRows.flatMap((link) =>
          link.survey_version?.survey_id === row.id
            ? [
                {
                  planId: link.project_id,
                  versionId: link.survey_version_id,
                  seq: link.survey_version.seq,
                },
              ]
            : [],
        ),
      };
    }),
  };
}

/** El reloj es del teléfono, y la base acepta fechas como "infinity", que no se pueden escribir. */
const dateOr = (date: string | undefined, other: string): string =>
  date !== undefined && Number.isFinite(Date.parse(date)) ? date : other;

/** Nombre del plano que sale de una pieza. */
export const planNameOf = ({ name, projectName }: Pick<Survey, "name" | "projectName">): string =>
  (projectName ? `${projectName} · ${name}` : name).slice(0, 120);

/**
 * Hace un plano nuevo con lo medido y devuelve su id. Si esa versión ya se había pasado, devuelve el
 * mismo plano: la base guarda el plano y el enlace en un solo paso y no deja hacer dos.
 */
export async function bringSurvey(
  db: Db,
  member: Member,
  surveyId: string,
  /** La versión que la persona tenía en pantalla. */
  versionId: string,
): Promise<string> {
  const found = await listSurveys(db, member.orgId, surveyId);
  const survey = found.state === "ready" ? found.surveys[0] : undefined;
  if (!survey?.latest) {
    throw new PlanError(404, "NOT_FOUND", "Esa pieza ya no está. Puede que la hayan borrado.");
  }
  if (survey.latest.id !== versionId) {
    throw new PlanError(409, "STALE", "Llegaron medidas nuevas. Revíselas y vuelva a tocar.");
  }
  if (!survey.latest.result) {
    throw new PlanError(422, "UNREADABLE", "No entiendo las medidas de esta pieza.");
  }
  if (survey.latest.result.escala?.provisional) {
    throw new PlanError(422, "PROVISIONAL", NEEDS_REAL_MEASURE);
  }
  const made = planFromSurvey(survey.latest.result, survey.name, versionId);
  if (!made.ok) throw new PlanError(422, "CANNOT", made.message);
  const bring = () =>
    db.schema("levanta").rpc("import_plan", {
      p_survey_version: versionId,
      p_name: planNameOf(survey),
      p_doc: made.doc as unknown as Json,
    });
  let { data, error } = await bring();
  // Dos toques a la vez: el segundo choca con el enlace del primero, y al repetir recibe su plano.
  if (error?.code === "23505") ({ data, error } = await bring());
  if (error?.code === "42501") {
    throw new PlanError(403, "FORBIDDEN", "Su cuenta no puede crear planos.");
  }
  if (error?.code === "23503") {
    throw new PlanError(404, "NOT_FOUND", "Esa pieza ya no está. Puede que la hayan borrado.");
  }
  if (error || typeof data !== "string") {
    throw new PlanError(503, "DB_UNAVAILABLE", "No pude guardar el plano. Vuelva a intentarlo.");
  }
  return data;
}
