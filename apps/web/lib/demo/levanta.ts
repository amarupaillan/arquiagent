import type { SurveyResult } from "../surveys/result.ts";
import { DEMO_ORG, DEMO_USER, type DemoRow, demoRow, type DemoStore } from "./store.ts";

/**
 * El esquema `levanta` de la demostración: tres piezas de ejemplo que siempre están. Solo entiende lo
 * que pide `lib/surveys/store.ts`. El enlace con su plano queda en los ajustes del plano.
 */
const id = (n: number): string => `de300000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const laser = (mm: number) => ({ mm, con: "laser" as const });

const kitchen: SurveyResult = {
  puntos: [
    [0, 0],
    [0, 4210],
    [3150, 4210],
    [3150, 2680],
    [5640, 2680],
    [5640, 0],
  ],
  muros: [laser(4210), laser(3150), laser(1530), laser(2490), laser(2680), laser(5640)],
  altura: laser(2620),
  espesor: { mm: 150, con: "huincha" },
  diagonales: [{ a: 0, b: 4, ...laser(6244) }],
  vanos: [
    {
      muro: 1,
      tipo: "ventana",
      bisagra: "izquierda",
      desde: laser(860),
      ancho: laser(1400),
      alto: laser(1000),
      antepecho: laser(1100),
    },
    {
      muro: 5,
      tipo: "puerta",
      bisagra: "derecha",
      desde: laser(420),
      ancho: laser(900),
      alto: laser(2050),
      antepecho: { mm: 0 },
    },
  ],
  escuadra: "medida",
  avisos: [],
};

const store: SurveyResult = {
  puntos: [
    [0, 0],
    [0, 2400],
    [3300, 2400],
    [3300, 0],
  ],
  muros: [{ mm: 2400 }, laser(3300), { mm: 2400 }, { mm: 3300 }],
  altura: null,
  espesor: null,
  diagonales: [],
  vanos: [
    {
      muro: 3,
      tipo: "puerta",
      bisagra: "izquierda",
      desde: { mm: 300 },
      ancho: { mm: 800 },
      alto: { mm: 2000 },
      antepecho: { mm: 0 },
    },
  ],
  escuadra: "supuesta",
  avisos: ["El muro 3 no calza con el mapa: mídalo de nuevo."],
};

const survey = (n: number, name: string, project: string | null, day: string, result?: object) => ({
  id: id(n),
  name,
  project_name: project,
  created_at: `${day}T14:00:00Z`,
  survey_version: result
    ? [{ id: id(n + 10), seq: 1, schema_version: 1, result, measured_at: `${day}T14:20:00Z` }]
    : [],
});
const SURVEYS = [
  survey(201, "Cocina", "Restaurante Lastarria", "2026-12-21", kitchen),
  survey(202, "Bodega", "Restaurante Lastarria", "2026-12-21", store),
  survey(203, "Baño de servicio", null, "2026-12-18"),
];

/** Una consulta que ignora todo menos el id pedido. */
class DemoList implements PromiseLike<{ data: unknown; error: null }> {
  private wanted: unknown;
  private readonly rows: () => DemoRow[];

  constructor(rows: () => DemoRow[]) {
    this.rows = rows;
  }
  select = (): this => this;
  is = (): this => this;
  order = (): this => this;
  limit = (): this => this;
  overrideTypes = (): this => this;
  eq(column: string, value: unknown): this {
    if (column === "id") this.wanted = value;
    return this;
  }
  then<A = { data: unknown; error: null }, B = never>(
    resolve?: ((value: { data: unknown; error: null }) => A | PromiseLike<A>) | null,
    reject?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): Promise<A | B> {
    const data = this.rows().filter((row) => this.wanted === undefined || row.id === this.wanted);
    return Promise.resolve({ data, error: null }).then(resolve, reject);
  }
}

const versionOf = (project: DemoRow): unknown =>
  (project.settings as { levanta_version?: string } | null)?.levanta_version;

export function demoLevanta(demo: DemoStore) {
  const links = (): DemoRow[] =>
    demo
      .read()
      .project.filter((project) => versionOf(project) !== undefined)
      .reverse()
      .map((project) => ({
        project_id: project.id,
        survey_version_id: versionOf(project),
        survey_version: {
          survey_id: SURVEYS.find((row) => row.survey_version[0]?.id === versionOf(project))?.id,
          seq: 1,
        },
      }));
  return {
    from: (table: string) => new DemoList(table === "survey" ? () => SURVEYS : links),
    /** `import_plan`: el plano y su enlace juntos, y repetirlo devuelve el mismo. */
    rpc: async (
      _name: string,
      args: { p_survey_version: string; p_name: string; p_doc: unknown },
    ) =>
      demo.change((tables) => {
        const before = tables.project.find((row) => versionOf(row) === args.p_survey_version);
        if (before) return { data: before.id, error: null };
        const own = { org_id: DEMO_ORG.id, created_by: DEMO_USER.id };
        const settings = { levanta_version: args.p_survey_version };
        const project = demoRow("project", { ...own, name: args.p_name, settings }, tables.project);
        const revision = { ...own, project_id: project.id, seq: 1, doc: args.p_doc };
        tables.project.push(project);
        tables.revision.push(demoRow("revision", revision, tables.revision));
        return { data: project.id, error: null };
      }),
  };
}
