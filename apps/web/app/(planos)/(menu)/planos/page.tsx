import type { Metadata } from "next";

import { LinkButton, PageHead } from "../../../../components/menu/parts";
import { PlanTile } from "../../../../components/menu/plan-tile";
import { PlanFilter } from "../../../../components/plan/plan-filter";
import { CAN_DRAW } from "../../../../lib/auth/roles";
import { requireMember } from "../../../../lib/auth/session";
import { factsOf } from "../../../../lib/plans/facts";
import { byLastChange } from "../../../../lib/plans/home";
import { myPlans } from "../../../../lib/plans/mine";

export const metadata: Metadata = { title: "Mis planos" };

export default async function PlansPage() {
  const member = await requireMember();
  const canDraw = CAN_DRAW.includes(member.role);
  const plans = byLastChange(await myPlans());
  const now = new Date();
  return (
    <>
      <PageHead
        title="Mis planos"
        text={plans.length > 0 ? "El último que se cambió va primero." : undefined}
      >
        {canDraw && plans.length > 0 ? (
          <LinkButton href="/planos/nuevo" icon="plus">
            Nuevo plano
          </LinkButton>
        ) : null}
      </PageHead>
      {plans.length === 0 ? (
        <div className="bg-sheet shadow-card flex flex-col items-start gap-3 rounded-xl p-6">
          <h2 className="text-[1.0625rem] font-semibold">Todavía no hay planos</h2>
          <p className="max-w-prose">
            Sáquele una foto a un croquis, cuénteme qué es y lo paso a plano con sus medidas.
          </p>
          {canDraw ? (
            <LinkButton href="/planos/nuevo" icon="plus">
              Nuevo plano
            </LinkButton>
          ) : (
            <p className="text-ink-soft">Su cuenta puede ver planos, pero no crearlos.</p>
          )}
        </div>
      ) : (
        <PlanFilter
          items={plans.map((plan) => ({
            id: plan.id,
            text: [plan.name, ...factsOf(plan).rooms, plan.lastSaid ?? ""].join(" "),
            card: <PlanTile plan={plan} now={now} />,
          }))}
        />
      )}
    </>
  );
}
