import { planDrawing } from "@arquiagent/plan-core";
import type { Metadata } from "next";
import Link from "next/link";

import { PageHeader } from "../../../components/plan/page-header";
import { PlanView } from "../../../components/plan/plan-view";
import { Button } from "../../../components/ui/button";
import { CAN_DRAW } from "../../../lib/auth/roles";
import { requireMember } from "../../../lib/auth/session";
import { listPlans, type PlanCard } from "../../../lib/plans/list";
import { hasPlan } from "../../../lib/sketch/prompt";
import { createServerSupabase } from "../../../lib/supabase/server";

export const metadata: Metadata = { title: "Mis planos" };

const dateFormat = new Intl.DateTimeFormat("es-CL", {
  day: "numeric",
  month: "long",
  timeZone: "America/Santiago",
});

export default async function PlansPage() {
  const member = await requireMember();
  const canDraw = CAN_DRAW.includes(member.role);
  const plans = await listPlans(await createServerSupabase());
  return (
    <>
      <PageHeader current="planos" />
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-2xl font-semibold">Mis planos</h1>
          {canDraw && plans.length > 0 ? <NewPlanButton /> : null}
        </div>
        {plans.length === 0 ? (
          <div className="border-ink bg-sheet flex flex-col items-start gap-4 border p-8">
            <p className="max-w-prose text-lg">
              Sáquele una foto a un croquis, cuénteme qué es y lo paso a plano con sus medidas.
            </p>
            {canDraw ? <NewPlanButton /> : <p>Todavía no hay planos.</p>}
          </div>
        ) : (
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {plans.map((plan) => (
              <PlanTile key={plan.id} plan={plan} />
            ))}
          </ul>
        )}
      </main>
    </>
  );
}

function NewPlanButton() {
  return (
    <Button asChild size="touch">
      <Link href="/planos/nuevo">Nuevo plano</Link>
    </Button>
  );
}

function PlanTile({ plan }: { plan: PlanCard }) {
  return (
    <li>
      <Link
        href={`/planos/${plan.id}`}
        className="border-line hover:border-ink focus-visible:outline-ring bg-sheet block border focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        <div className="relative aspect-[4/3]">
          {hasPlan(plan.doc) ? (
            <PlanView
              drawing={planDrawing(plan.doc)}
              small
              label={`Plano ${plan.name}`}
              className="absolute inset-3 h-[calc(100%-1.5rem)] w-[calc(100%-1.5rem)]"
            />
          ) : (
            <p className="text-ink-soft absolute inset-0 m-auto h-fit text-center">
              Todavía sin dibujo
            </p>
          )}
        </div>
        <div className="border-line border-t px-4 py-3">
          <p className="truncate font-semibold">{plan.name}</p>
          <p className="text-ink-soft text-base">
            {dateFormat.format(new Date(plan.createdAt))}
            {plan.pending ? ", con una propuesta por revisar" : ""}
          </p>
        </div>
      </Link>
    </li>
  );
}
