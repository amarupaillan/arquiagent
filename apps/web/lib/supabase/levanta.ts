import type { Json } from "../database.types";

// El esquema `levanta` (migraciones 20261222100000 y 20261222100100), escrito a mano: el generador solo
// lee `public`. Aquí va únicamente lo que ArquiAgent usa. No se escribe en estas tablas: la única puerta
// es `import_plan`, que crea el plano y su enlace en un solo paso.
interface ReadOnly<Row> {
  Row: Row;
  Insert: Record<string, never>;
  Update: Record<string, never>;
  Relationships: [];
}

export type LevantaSchema = {
  Tables: {
    survey: ReadOnly<{
      id: string;
      org_id: string;
      name: string | null;
      project_name: string | null;
      surveyed_on: string | null;
      created_at: string;
      deleted_at: string | null;
    }>;
    survey_version: ReadOnly<{
      id: string;
      org_id: string;
      survey_id: string;
      seq: number;
      schema_version: number;
      result: Json | null;
      measured_at: string;
    }>;
    plan_link: ReadOnly<{
      org_id: string;
      survey_version_id: string;
      project_id: string;
      created_at: string;
    }>;
  };
  Views: Record<never, never>;
  Functions: {
    import_plan: {
      Args: { p_survey_version: string; p_name: string; p_doc: Json };
      Returns: string;
    };
  };
};
