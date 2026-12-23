import { type Doc, type Drawing, planDrawing } from "@arquiagent/plan-core";
import { isOverhead } from "@arquiagent/plan-core/labels";
import type { MeasuredV2 } from "@arquiagent/scan-contract";

import { squareMetres } from "../../components/plan/format";
import { MAX_NAMED, planFromSurvey, type SurveyPlan } from "./convert";
import { type AnyResult, clockwiseArea } from "./result";
import type { Survey } from "./store";

export interface SurveyFacts {
  plan: SurveyPlan;
  drawing: Drawing | null;
  /** Medidas que todavía son aproximadas o que faltan. */
  missing: number;
  /** Superficie, muros, vanos y equipos, en palabras. */
  text: string;
}

/** Lo que se cuenta de una pieza medida. null: todavía no hay medidas que se entiendan. */
export const surveyFacts = (survey: Survey): SurveyFacts | null => factsOf(survey, true);

/** Lo mismo para una miniatura, que no escribe los nombres: buscarles lugar es lo que demora. */
export const tileFacts = (survey: Survey): SurveyFacts | null => factsOf(survey, false);

function factsOf(survey: Survey, names: boolean): SurveyFacts | null {
  const { latest, name } = survey;
  if (!latest?.result) return null;
  const { result } = latest;
  const plan = planFromSurvey(result, name, latest.id);
  const openings = result.vanos.length;
  const equipment = result.equipos?.length ?? 0;
  const doubtful = result.equipos?.filter(({ confirmado }) => !confirmado).length ?? 0;
  return {
    plan,
    drawing: plan.ok
      ? names && equipment <= MAX_NAMED
        ? askNames(planDrawing(plan.doc), result)
        : withoutNames(plan.doc)
      : null,
    missing: missingIn(result),
    text: [
      squareMetres(clockwiseArea(result.puntos) / 1_000_000),
      `${result.muros.length} muros`,
      ...(openings > 0
        ? [openings === 1 ? "1 puerta o ventana" : `${openings} puertas y ventanas`]
        : []),
      ...(equipment > 0
        ? [
            `${equipment === 1 ? "1 equipo" : `${equipment} equipos`}${doubtful > 0 ? `, ${doubtful} sin confirmar` : ""}`,
          ]
        : []),
    ].join(" · "),
  };
}

/** Qué va colgado sale del nombre: se anota antes de borrarlo. */
function withoutNames(doc: Doc): Drawing {
  const equipment = Object.entries(doc.equipment).map(
    ([id, item]) => [id, { ...item, label: " " }] as const,
  );
  const drawing = planDrawing({ ...doc, equipment: Object.fromEntries(equipment) });
  return {
    ...drawing,
    equipment: drawing.equipment.map((item) => ({
      ...item,
      label: "",
      overhead: isOverhead(doc.equipment[item.id]?.label ?? ""),
    })),
  };
}

/** Un equipo que nadie confirmó se dibuja con su nombre como pregunta: "¿horno?". */
function askNames(drawing: Drawing, { equipos = [] }: AnyResult): Drawing {
  const doubtful = new Set(
    equipos.flatMap(({ confirmado }, index) => (confirmado ? [] : [`e${index + 1}`])),
  );
  return {
    ...drawing,
    equipment: drawing.equipment.map((item) =>
      doubtful.has(item.id) ? { ...item, label: `¿${item.label}?` } : item,
    ),
  };
}

function missingIn(result: AnyResult): number {
  const { muros, altura, espesor, vanos, diagonales, equipos = [], instalaciones = [] } = result;
  const all: Array<MeasuredV2 | null> = [
    ...muros,
    altura,
    ...vanos.flatMap(({ tipo, desde, ancho, alto, antepecho }) => [
      desde,
      ancho,
      alto,
      ...(tipo === "ventana" || antepecho.estimada ? [antepecho] : []),
    ]),
    // El espesor y las diagonales no hacen falta, pero si los calculó la cámara están por comprobar.
    ...[espesor, ...diagonales].filter((item) => item?.estimada),
    ...equipos.flatMap(({ ancho, fondo, alto, base }) => [ancho, fondo, alto, base]),
    ...instalaciones.map((item) => item.altura),
  ];
  return all.filter((item) => !item?.con).length;
}

export const missingText = (missing: number): string =>
  missing === 0
    ? "Todo medido"
    : missing === 1
      ? "Falta comprobar 1 medida"
      : `Falta comprobar ${missing} medidas`;
