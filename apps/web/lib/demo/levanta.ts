import type { SurveyResultV2 } from "@arquiagent/scan-contract";

import type { SurveyResult } from "../surveys/result.ts";
import { DEMO_ORG, DEMO_USER, type DemoRow, demoRow, type DemoStore } from "./store.ts";

/**
 * El esquema `levanta` de la demostración: cuatro piezas de ejemplo que siempre están. Solo entiende lo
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

const camera = (mm: number, error_mm: number) => ({
  mm,
  estimada: { error_mm, referencia: "horno" },
});

/** Medida con la cámara (versión 2): la escala sale del horno, y la IA reconoció los equipos. */
const cafe: SurveyResultV2 = {
  puntos: [
    [0, 0],
    [0, 3480],
    [2610, 3480],
    [2610, 2150],
    [5020, 2150],
    [5020, 0],
  ],
  muros: [
    camera(3480, 21),
    camera(2610, 16),
    camera(1330, 9),
    camera(2410, 15),
    { mm: 2150, con: "huincha" },
    camera(5020, 30),
  ],
  altura: camera(2540, 24),
  espesor: null,
  diagonales: [],
  vanos: [
    {
      muro: 5,
      tipo: "puerta",
      bisagra: "izquierda",
      desde: camera(3900, 26),
      ancho: camera(850, 14),
      alto: camera(2040, 20),
      antepecho: { mm: 0 },
    },
    {
      muro: 1,
      tipo: "ventana",
      bisagra: "izquierda",
      desde: camera(1350, 16),
      ancho: camera(900, 14),
      alto: camera(800, 14),
      antepecho: camera(1150, 16),
    },
  ],
  escuadra: "supuesta",
  avisos: [],
  equipos: [
    {
      id: "horno",
      nombre: "horno",
      x: 420,
      y: 2200,
      giro: 90,
      ancho: camera(900, 5),
      fondo: camera(800, 12),
      alto: camera(1680, 18),
      base: camera(0, 8),
      confirmado: true,
    },
    {
      id: "meson",
      nombre: "mesón",
      x: 3300,
      y: 360,
      giro: 180,
      ancho: camera(2400, 17),
      fondo: camera(700, 12),
      alto: camera(900, 13),
      base: camera(0, 8),
      confirmado: true,
    },
    {
      id: "refrigerador",
      nombre: "refrigerador",
      x: 4640,
      y: 1700,
      giro: -90,
      ancho: camera(700, 14),
      fondo: camera(720, 14),
      alto: camera(1950, 20),
      base: camera(0, 8),
      confirmado: false,
    },
  ],
  instalaciones: [
    {
      id: "gas",
      tipo: "gas",
      nota: "llave de paso",
      x: 0,
      y: 1500,
      altura: camera(450, 12),
      muro: 0,
      confirmado: false,
    },
  ],
  escala: {
    provisional: false,
    referencias: [{ id: "horno", tipo: "spec_sheet", nombre: "el horno", mm: 900, error_mm: 3 }],
  },
};

const survey = (
  n: number,
  name: string,
  project: string | null,
  day: string,
  result?: object,
  schema_version = 1,
) => ({
  id: id(n),
  name,
  project_name: project,
  created_at: `${day}T14:00:00Z`,
  survey_version: result
    ? [{ id: id(n + 10), seq: 1, schema_version, result, measured_at: `${day}T14:20:00Z` }]
    : [],
});
const SURVEYS = [
  survey(201, "Cocina", "Restaurante Lastarria", "2026-12-21", kitchen),
  survey(202, "Bodega", "Restaurante Lastarria", "2026-12-21", store),
  survey(204, "Cocina con cámara", "Cafetería de ejemplo", "2026-12-20", cafe, 2),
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
