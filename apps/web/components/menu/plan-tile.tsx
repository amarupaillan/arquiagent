import type { Drawing } from "@arquiagent/plan-core";
import Link from "next/link";

import { factsOf } from "../../lib/plans/facts";
import type { PlanCard } from "../../lib/plans/list";
import { tintOf, when } from "../../lib/plans/when";
import { PlanView } from "../plan/plan-view";

/** El dibujo de un plano sobre su color. */
export function PlanCover({
  plan,
  drawing,
}: {
  plan: Pick<PlanCard, "id" | "name" | "doc">;
  drawing: Drawing | null;
}) {
  return (
    <div className={`cover cover-${tintOf(plan.id)} relative aspect-[16/10]`}>
      {drawing ? (
        <PlanView
          drawing={drawing}
          small
          label={`Plano ${plan.name}`}
          className="absolute inset-4 h-[calc(100%-2rem)] w-[calc(100%-2rem)]"
        />
      ) : (
        <p className="text-ink absolute inset-0 m-auto h-fit px-4 text-center">
          {plan.doc ? "Todavía sin dibujo" : "Está guardado, pero no lo puedo mostrar"}
        </p>
      )}
    </div>
  );
}

/** Tarjeta de un plano: su dibujo sobre su color, el nombre y en qué quedó. */
export function PlanTile({ plan, now }: { plan: PlanCard; now: Date }) {
  const { drawing, text } = factsOf(plan);
  return (
    <Link
      href={`/planos/${plan.id}`}
      className="bg-sheet shadow-card hover:shadow-lift flex h-full flex-col overflow-hidden rounded-xl transition-shadow"
    >
      <PlanCover plan={plan} drawing={drawing} />
      <div className="flex flex-1 flex-col gap-0.5 px-3 pt-2.5 pb-3">
        <p className="line-clamp-2 leading-snug font-medium">{plan.name}</p>
        <p className="text-ink-soft text-[0.8125rem]">{text.join(" · ")}</p>
        <div className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1 pt-2">
          {plan.pending ? (
            <span className="bg-pencil-soft text-pencil rounded-[5px] px-2 py-0.5 text-xs font-medium">
              Propuesta por revisar
            </span>
          ) : null}
          <span className="text-ink-soft text-[0.8125rem]">{when(plan.updatedAt, now)}</span>
        </div>
      </div>
    </Link>
  );
}
