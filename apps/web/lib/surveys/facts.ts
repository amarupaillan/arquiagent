import { type Drawing, planDrawing } from "@arquiagent/plan-core";

import { squareMetres } from "../../components/plan/format";
import { planFromSurvey, type SurveyPlan } from "./convert";
import { clockwiseArea, type Measured, type SurveyResult } from "./result";
import type { Survey } from "./store";

export interface SurveyFacts {
  plan: SurveyPlan;
  drawing: Drawing | null;
  /** Medidas que todavía son aproximadas o que faltan. */
  missing: number;
  /** Superficie, muros y vanos, en palabras. */
  text: string;
}

/** Lo que se cuenta de una pieza medida. null: todavía no hay medidas que se entiendan. */
export function surveyFacts(survey: Survey): SurveyFacts | null {
  const { latest, name } = survey;
  if (!latest?.result) return null;
  const { result } = latest;
  const plan = planFromSurvey(result, name, latest.id);
  const openings = result.vanos.length;
  return {
    plan,
    drawing: plan.ok ? planDrawing(plan.doc) : null,
    missing: missingIn(result),
    text: [
      squareMetres(clockwiseArea(result.puntos) / 1_000_000),
      `${result.muros.length} muros`,
      ...(openings > 0
        ? [openings === 1 ? "1 puerta o ventana" : `${openings} puertas y ventanas`]
        : []),
    ].join(" · "),
  };
}

function missingIn({ muros, altura, vanos }: SurveyResult): number {
  const all: Array<Measured | null> = [
    ...muros,
    altura,
    ...vanos.flatMap(({ tipo, desde, ancho, alto, antepecho }) => [
      desde,
      ancho,
      alto,
      ...(tipo === "ventana" ? [antepecho] : []),
    ]),
  ];
  return all.filter((item) => !item?.con).length;
}

export const missingText = (missing: number): string =>
  missing === 0
    ? "Todo medido"
    : missing === 1
      ? "Falta comprobar 1 medida"
      : `Falta comprobar ${missing} medidas`;
