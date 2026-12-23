import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { BackLink } from "../../../../../components/menu/back-link";
import { Chip } from "../../../../../components/menu/chip";
import { MenuIcon } from "../../../../../components/menu/icons";
import { LinkButton, PageHead, Panel } from "../../../../../components/menu/parts";
import { BringButton } from "../../../../../components/surveys/bring-button";
import { Measures } from "../../../../../components/surveys/measures";
import { SurveyDrawing } from "../../../../../components/surveys/survey-drawing";
import { CAN_DRAW } from "../../../../../lib/auth/roles";
import { requireMember } from "../../../../../lib/auth/session";
import { myPlans } from "../../../../../lib/plans/mine";
import { when } from "../../../../../lib/plans/when";
import { parseProjectId } from "../../../../../lib/project-id";
import { createServerSupabase } from "../../../../../lib/supabase/server";
import { missingText, surveyFacts } from "../../../../../lib/surveys/facts";
import { listSurveys } from "../../../../../lib/surveys/store";
import { bring } from "../actions";

interface Props {
  params: Promise<{ id: string }>;
}

export const metadata: Metadata = { title: "Levantamiento" };

export default async function SurveyPage({ params }: Props) {
  const member = await requireMember();
  const id = parseProjectId((await params).id);
  if (id === null) notFound();
  const [found, plans] = await Promise.all([
    listSurveys(await createServerSupabase(), member.orgId, id),
    myPlans(),
  ]);
  const survey = found.state === "ready" ? found.surveys[0] : undefined;
  if (!survey) notFound();

  const { latest } = survey;
  const facts = surveyFacts(survey);
  const result = latest?.result;
  const canBring = CAN_DRAW.includes(member.role) && facts?.plan.ok === true;
  const current = survey.plans.find((link) => link.versionId === latest?.id);
  const open = plans.find((plan) => plan.id === current?.planId);
  const problems = [
    ...(result?.avisos ?? []),
    ...(result?.escuadra === "supuesta"
      ? ["Nadie midió las diagonales: supuse esquinas rectas."]
      : []),
    ...(facts
      ? facts.plan.ok
        ? [...facts.plan.check, ...facts.plan.left]
        : [facts.plan.message]
      : []),
  ];
  const made =
    survey.plans.length > 0 ? (
      <Panel title="Planos de esta pieza">
        {current ? null : (
          <p className="text-doubt px-3.5 pb-2.5">
            Se volvió a medir después. El plano que ya hizo no cambia.
          </p>
        )}
        <ul>
          {survey.plans.map(({ planId, seq }) => {
            const plan = plans.find((item) => item.id === planId);
            return (
              <li key={planId} className="border-line/70 border-t">
                {plan ? (
                  <Link
                    href={`/planos/${planId}`}
                    className="hover:bg-paper flex min-h-11 items-center gap-3 px-3.5 py-2.5"
                  >
                    <span className="min-w-0 flex-1">{plan.name}</span>
                    <span className="text-ink-soft text-[0.8125rem]">Medición {seq}</span>
                    <MenuIcon name="chevron" />
                  </Link>
                ) : (
                  <p className="text-ink-soft px-3.5 py-2.5">
                    El plano de la medición {seq} no está en su lista. Puede estar en la papelera.
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </Panel>
    ) : null;
  return (
    <>
      <BackLink href="/levantamientos">Levantamientos</BackLink>
      <PageHead
        title={survey.name}
        text={[
          survey.projectName,
          `${latest ? "Medida" : "Creada"} ${when(survey.measuredAt, new Date())}`,
          facts?.text,
        ]
          .filter(Boolean)
          .join(" · ")}
      >
        {open ? (
          <LinkButton href={`/planos/${open.id}`} icon="folder">
            Abrir el plano
          </LinkButton>
        ) : canBring && latest && !current ? (
          <BringButton surveyId={survey.id} versionId={latest.id} bring={bring}>
            {survey.plans.length > 0 ? "Hacer otro plano con lo nuevo" : "Pasar a plano"}
          </BringButton>
        ) : null}
      </PageHead>
      {result?.escala?.provisional ? (
        <p className="bg-doubt-soft text-doubt mb-3.5 rounded-lg p-3">
          <strong className="font-semibold">Escala provisional.</strong> Nadie ha dado una medida
          real de esta pieza, así que todos los tamaños pueden estar corridos. Mida un muro con
          láser o huincha antes de usarlos.
        </p>
      ) : null}
      {facts && result ? (
        <div className="grid items-start gap-3.5 lg:grid-cols-[minmax(0,1.62fr)_minmax(0,1fr)]">
          <div className="grid min-w-0 gap-3.5">
            <div className="bg-sheet shadow-card rounded-xl p-4">
              <SurveyDrawing
                facts={facts}
                result={result}
                name={survey.name}
                className="h-auto max-h-[70dvh] w-full"
              />
            </div>
            {problems.length > 0 ? (
              <Panel title="Para revisar">
                <ul>
                  {problems.map((text, index) => (
                    <li key={index} className="border-line/70 border-t px-3.5 py-2.5 break-words">
                      {text}
                    </li>
                  ))}
                </ul>
              </Panel>
            ) : null}
          </div>
          <div className="grid min-w-0 gap-3.5">
            {made}
            <Panel
              title="Medidas"
              action={
                <span className="pr-2">
                  <Chip tone={facts.missing > 0 ? "doubt" : "plain"}>
                    {missingText(facts.missing)}
                  </Chip>
                </span>
              }
            >
              <Measures result={result} />
            </Panel>
          </div>
        </div>
      ) : (
        <div className="grid max-w-prose gap-3.5">
          <p className="bg-sheet shadow-card rounded-xl p-6">
            {latest?.sent
              ? "Las medidas están guardadas y no se perdió nada, pero esta versión de la app no las entiende. Avísele a Amaru."
              : "La pieza está creada, pero el teléfono todavía no sube sus medidas. Suben solas cuando Levanta se abre con señal."}
          </p>
          {made}
        </div>
      )}
    </>
  );
}
