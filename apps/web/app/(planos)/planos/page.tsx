import { planDrawing } from "@arquiagent/plan-core";
import type { Metadata } from "next";
import Link from "next/link";

import { PageHeader } from "../../../components/plan/page-header";
import { PlanFilter } from "../../../components/plan/plan-filter";
import { PlanView, squareMetres } from "../../../components/plan/plan-view";
import { Button } from "../../../components/ui/button";
import { CAN_DRAW } from "../../../lib/auth/roles";
import { requireMember } from "../../../lib/auth/session";
import { listPlans, type PlanCard } from "../../../lib/plans/list";
import { hasPlan } from "../../../lib/sketch/prompt";
import { createServerSupabase } from "../../../lib/supabase/server";

export const metadata: Metadata = { title: "Mis planos" };

const zone = "America/Santiago";
const dayFormat = new Intl.DateTimeFormat("es-CL", {
  day: "numeric",
  month: "short",
  timeZone: zone,
});
const timeFormat = new Intl.DateTimeFormat("es-CL", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: zone,
});
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: zone });

/** "hoy, 14:05", "ayer, 09:30" o "11 dic., 23:10". */
function when(iso: string, now: Date): string {
  const date = new Date(iso);
  const day = dayKey.format(date);
  const yesterday = new Date(now.getTime() - 86_400_000);
  const label =
    day === dayKey.format(now)
      ? "hoy"
      : day === dayKey.format(yesterday)
        ? "ayer"
        : dayFormat.format(date);
  return `${label}, ${timeFormat.format(date)}`;
}

export default async function PlansPage() {
  const member = await requireMember();
  const canDraw = CAN_DRAW.includes(member.role);
  const plans = await listPlans(await createServerSupabase());
  const now = new Date();
  return (
    <>
      <PageHeader current="planos" />
      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-plan text-4xl leading-tight font-medium">Mis planos</h1>
            {plans.length > 0 ? (
              <p className="text-ink-soft">El último que se cambió va primero.</p>
            ) : null}
          </div>
          {canDraw && plans.length > 0 ? <NewPlanButton /> : null}
        </div>
        {plans.length === 0 ? (
          <div className="bg-sheet shadow-card flex flex-col items-start gap-5 rounded-xl border p-8 sm:p-10">
            <p className="font-plan text-2xl font-medium">Todavía no hay planos</p>
            <p className="max-w-prose text-lg">
              Sáquele una foto a un croquis, cuénteme qué es y lo paso a plano con sus medidas.
            </p>
            {canDraw ? (
              <NewPlanButton />
            ) : (
              <p className="text-ink-soft">Su cuenta puede ver planos, pero no crearlos.</p>
            )}
          </div>
        ) : (
          <PlanFilter
            items={[...plans]
              .sort((p, q) => Date.parse(q.updatedAt) - Date.parse(p.updatedAt))
              .map((plan) => cardOf(plan, now))}
          />
        )}
      </main>
    </>
  );
}

function NewPlanButton() {
  return (
    <Button asChild size="lg">
      <Link href="/planos/nuevo">
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        >
          <path d="M12 5v14M5 12h14" />
        </svg>
        Nuevo plano
      </Link>
    </Button>
  );
}

function cardOf(plan: PlanCard, now: Date) {
  const drawing = plan.doc && hasPlan(plan.doc) ? planDrawing(plan.doc) : null;
  const rooms = drawing?.notes.map((note) => note.text).filter(Boolean) ?? [];
  const area = drawing?.rooms.reduce((sum, room) => sum + room.area_m2, 0) ?? 0;
  const facts = [
    `Versión ${plan.version}`,
    area > 0 ? squareMetres(area) : null,
    rooms.length > 0 ? sentenceCase(rooms.slice(0, 2).join(", ")) : null,
  ].filter((fact): fact is string => fact !== null);
  return {
    id: plan.id,
    text: [plan.name, ...rooms, plan.lastSaid ?? ""].join(" "),
    card: (
      <Link
        href={`/planos/${plan.id}`}
        className="group bg-sheet border-line shadow-card hover:shadow-lift hover:border-line-strong focus-visible:outline-ring flex h-full flex-col overflow-hidden rounded-xl border transition-shadow focus-visible:outline-3 focus-visible:outline-offset-2"
      >
        <div className="drafting-grid border-line relative aspect-[4/3] border-b">
          {drawing ? (
            <PlanView
              drawing={drawing}
              small
              label={`Plano ${plan.name}`}
              className="absolute inset-5 h-[calc(100%-2.5rem)] w-[calc(100%-2.5rem)]"
            />
          ) : (
            <p className="text-ink-soft absolute inset-0 m-auto h-fit text-center">
              {plan.doc ? "Todavía sin dibujo" : "Está guardado, pero no lo puedo mostrar"}
            </p>
          )}
          {plan.pending ? (
            <span className="bg-pencil absolute top-3 left-3 rounded-full px-3 py-1 text-sm font-semibold text-white">
              Propuesta por revisar
            </span>
          ) : null}
        </div>
        <div className="flex flex-1 flex-col gap-1.5 px-5 py-4">
          <p className="line-clamp-2 text-lg leading-snug font-semibold group-hover:underline group-hover:underline-offset-4">
            {plan.name}
          </p>
          <p className="text-ink-soft text-base">{facts.join(" · ")}</p>
          {plan.lastSaid ? (
            <p className="text-ink line-clamp-2 text-base italic">“{plan.lastSaid}”</p>
          ) : null}
          <p className="text-ink-soft mt-auto pt-2 text-base">
            Cambiado {when(plan.updatedAt, now)}
          </p>
        </div>
      </Link>
    ),
  };
}

const sentenceCase = (text: string): string =>
  text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
