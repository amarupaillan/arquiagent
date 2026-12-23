import Link from "next/link";

import { tintOf, when } from "../../lib/plans/when";
import { missingText, surveyFacts } from "../../lib/surveys/facts";
import type { Survey } from "../../lib/surveys/store";
import { Chip } from "../menu/chip";
import { SurveyDrawing } from "./survey-drawing";

/** Tarjeta de una pieza medida: su dibujo, qué falta por comprobar y si ya es un plano. */
export function SurveyTile({ survey, now }: { survey: Survey; now: Date }) {
  const facts = surveyFacts(survey);
  const result = survey.latest?.result;
  return (
    <Link
      href={`/levantamientos/${survey.id}`}
      className="bg-sheet shadow-card hover:shadow-lift flex h-full flex-col overflow-hidden rounded-xl transition-shadow"
    >
      <div className={`cover cover-${tintOf(survey.id)} relative aspect-[16/10]`}>
        {facts && result ? (
          <SurveyDrawing
            facts={facts}
            result={result}
            name={survey.name}
            small
            className="absolute inset-4 h-[calc(100%-2rem)] w-[calc(100%-2rem)]"
          />
        ) : (
          <p className="text-ink absolute inset-0 m-auto h-fit px-4 text-center">
            {survey.latest?.sent
              ? "Está guardada, pero no la puedo mostrar"
              : "Todavía sin medidas"}
          </p>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-0.5 px-3 pt-2.5 pb-3">
        <p className="line-clamp-2 leading-snug font-medium">{survey.name}</p>
        {facts ? <p className="text-ink-soft text-[0.8125rem]">{facts.text}</p> : null}
        <div className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1 pt-2">
          {facts ? (
            <Chip tone={facts.missing > 0 ? "doubt" : "plain"}>{missingText(facts.missing)}</Chip>
          ) : null}
          {result?.escala?.provisional ? <Chip tone="doubt">Escala provisional</Chip> : null}
          {survey.plans.length > 0 ? <Chip>Ya es un plano</Chip> : null}
          <span className="text-ink-soft text-[0.8125rem]">{when(survey.measuredAt, now)}</span>
        </div>
      </div>
    </Link>
  );
}
