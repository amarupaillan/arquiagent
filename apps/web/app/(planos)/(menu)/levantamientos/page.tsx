import type { Metadata } from "next";

import { PageHead } from "../../../../components/menu/parts";
import { SurveyTile } from "../../../../components/surveys/survey-tile";
import { requireMember } from "../../../../lib/auth/session";
import { createServerSupabase } from "../../../../lib/supabase/server";
import { listSurveys, type Survey } from "../../../../lib/surveys/store";

export const metadata: Metadata = { title: "Levantamientos" };

export default async function SurveysPage() {
  const member = await requireMember();
  const found = await listSurveys(await createServerSupabase(), member.orgId);
  const surveys = found.state === "ready" ? found.surveys : [];
  const now = new Date();
  return (
    <>
      <PageHead
        title="Levantamientos"
        {...(surveys.length > 0 ? { text: "Piezas medidas en obra con Levanta." } : {})}
      />
      {found.state === "off" ? (
        <Empty title="Falta conectar Levanta">
          El lugar para las mediciones ya está creado, pero todavía no está abierto. Lo activa Amaru
          una sola vez, en la configuración de la base.
        </Empty>
      ) : surveys.length === 0 ? (
        <Empty title="Todavía no hay piezas medidas">
          Cuando mida una pieza con Levanta en el teléfono, va a aparecer aquí con sus medidas,
          lista para pasarla a un plano.
        </Empty>
      ) : (
        <div className="space-y-6">
          {byProject(surveys).map(([project, pieces]) => (
            <section key={project ?? ""}>
              <h2 className="pb-2 text-[0.9375rem] font-semibold tracking-tight">
                {project ?? "Sin proyecto"}
              </h2>
              <ul className="grid grid-cols-1 gap-3 min-[460px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {pieces.map((survey) => (
                  <li key={survey.id}>
                    <SurveyTile survey={survey} now={now} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

function Empty({ title, children }: { title: string; children: string }) {
  return (
    <div className="bg-sheet shadow-card space-y-2 rounded-xl p-6">
      <h2 className="text-[1.0625rem] font-semibold">{title}</h2>
      <p className="max-w-prose">{children}</p>
    </div>
  );
}

/** El proyecto es un texto que se escribe en el teléfono. Va primero el de la pieza más nueva. */
function byProject(surveys: readonly Survey[]): Array<[string | null, Survey[]]> {
  const groups = new Map<string | null, Survey[]>();
  for (const survey of surveys) {
    groups.set(survey.projectName, [...(groups.get(survey.projectName) ?? []), survey]);
  }
  return [...groups];
}
