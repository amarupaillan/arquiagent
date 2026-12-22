import type { Metadata } from "next";
import Link from "next/link";

import { MenuIcon } from "../../../../components/menu/icons";
import { LinkButton, MoreLink, PageHead, Panel } from "../../../../components/menu/parts";
import { PlanTile } from "../../../../components/menu/plan-tile";
import { CAN_DRAW } from "../../../../lib/auth/roles";
import { requireMember } from "../../../../lib/auth/session";
import { homeOf } from "../../../../lib/plans/home";
import { myPlans } from "../../../../lib/plans/mine";
import { listLearned } from "../../../../lib/plans/store";
import { greeting, longDay, when } from "../../../../lib/plans/when";
import { createServerSupabase } from "../../../../lib/supabase/server";

export const metadata: Metadata = { title: "Inicio" };

export default async function HomePage() {
  const member = await requireMember();
  const [plans, notes] = await Promise.all([
    myPlans(),
    createServerSupabase().then((db) => listLearned(db, member.orgId)),
  ]);
  const canDraw = CAN_DRAW.includes(member.role);
  const { recent, toDecide, said } = homeOf(plans);
  const now = new Date();
  // En el iPad vertical va antes que los planos; en horizontal, en la columna derecha. Se escribe en los
  // dos lugares y se muestra uno, para que el teclado y el lector sigan el mismo orden que se ve.
  const decide = (
    <Panel title="Por decidir">
      {toDecide.length === 0 ? (
        <p className="text-ink-soft px-3.5 pb-4">No hay nada esperando.</p>
      ) : (
        <ul>
          {toDecide.map((plan) => (
            <li key={plan.id} className="border-line/70 border-t">
              <Link
                href={`/planos/${plan.id}`}
                className="hover:bg-paper flex items-center gap-3 px-3.5 py-2.5"
              >
                <span className="bg-pencil-soft text-pencil grid size-8 shrink-0 place-items-center rounded-lg">
                  <MenuIcon name="eye" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2">{plan.name}</span>
                  <span className="text-ink-soft block text-[0.8125rem]">
                    {canDraw ? "Propuesta por revisar" : "Propuesta sin revisar"}
                  </span>
                </span>
                <MenuIcon name="chevron" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
  return (
    <>
      <PageHead title={greeting(now)} text={longDay(now)} />
      <div className="grid items-start gap-3.5 lg:grid-cols-[minmax(0,1.62fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 gap-3.5">
          {canDraw ? (
            <section className="menu-hero rounded-[14px] p-5">
              <h2 className="text-[1.0625rem] font-semibold tracking-tight">Empezar un plano</h2>
              <p className="mt-1 mb-4 max-w-prose text-white/85">
                Con la foto de un croquis, o contándome qué es. Le propongo el plano con sus medidas
                y le pregunto lo que no entienda.
              </p>
              <LinkButton href="/planos/nuevo" icon="camera" light>
                Nuevo plano
              </LinkButton>
            </section>
          ) : null}
          <div className="lg:hidden">{decide}</div>
          <section>
            <div className="flex min-h-11 items-center justify-between">
              <h2 className="text-[0.9375rem] font-semibold tracking-tight">Planos en curso</h2>
              {plans.length > 0 ? <MoreLink href="/planos">Ver todos</MoreLink> : null}
            </div>
            {recent.length === 0 ? (
              <p className="bg-sheet shadow-card rounded-xl p-5">
                Todavía no hay planos.{" "}
                {canDraw
                  ? "El primero parte con la foto de un croquis."
                  : "Su cuenta puede ver planos, pero no crearlos."}
              </p>
            ) : (
              <ul className="grid grid-cols-1 gap-3 min-[460px]:grid-cols-2 lg:grid-cols-3">
                {recent.map((plan, index) => (
                  <li key={plan.id} className={index === 3 ? "lg:hidden" : ""}>
                    <PlanTile plan={plan} now={now} />
                  </li>
                ))}
              </ul>
            )}
          </section>
          {said.length > 0 ? (
            <Panel title="Lo último que pidió">
              <ul>
                {said.map((plan) => (
                  <li key={plan.id} className="border-line/70 border-t">
                    <Link
                      href={`/planos/${plan.id}`}
                      className="hover:bg-paper grid min-h-11 gap-x-4 px-3.5 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)_auto]"
                    >
                      <span className="truncate font-medium">{plan.name}</span>
                      <span className="line-clamp-2">{plan.lastSaid}</span>
                      <span className="text-ink-soft text-[0.8125rem] whitespace-nowrap">
                        {when(plan.updatedAt, now)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}
        </div>
        <div className="grid min-w-0 gap-3.5">
          <div className="max-lg:hidden">{decide}</div>
          <Panel
            title="Lo que aprendí de usted"
            action={<MoreLink href="/aprendido">Ver todo</MoreLink>}
          >
            {notes.length === 0 ? (
              <p className="text-ink-soft px-3.5 pb-4">
                Todavía nada. Cuando me corrija algo que sirva para otros planos, le pregunto si lo
                recuerdo.
              </p>
            ) : (
              <ul>
                {notes.slice(0, 4).map((note) => (
                  <li key={note.id} className="border-line/70 border-t px-3.5 py-2.5 break-words">
                    {note.text}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
