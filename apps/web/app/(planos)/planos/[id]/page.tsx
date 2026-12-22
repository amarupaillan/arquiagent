import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ActionButton } from "../../../../components/menu/action-buttons";
import { PageHeader } from "../../../../components/plan/page-header";
import { PlanDesk } from "../../../../components/scene/plan-desk";
import { StatusMessage } from "../../../../components/status-page";
import { Button } from "../../../../components/ui/button";
import { CAN_DRAW, CAN_TRASH } from "../../../../lib/auth/roles";
import { requireMember } from "../../../../lib/auth/session";
import { getProduct } from "../../../../lib/library/store";
import { isUnreadable } from "../../../../lib/plans/doc";
import { isInTrash, PlanError } from "../../../../lib/plans/errors";
import { jobView } from "../../../../lib/plans/jobs";
import { lessonFor } from "../../../../lib/plans/learning";
import { markerOf } from "../../../../lib/plans/marker";
import { listLearned, loadPlan } from "../../../../lib/plans/store";
import { viewOf } from "../../../../lib/plans/state";
import { parseProjectId } from "../../../../lib/project-id";
import { createServerSupabase } from "../../../../lib/supabase/server";
import { remember } from "../../aprendido/actions";
import { restorePlan } from "../../papelera/actions";

interface Props {
  params: Promise<{ id: string }>;
  /** `equipo`: producto de la librería que se viene a poner. */
  searchParams: Promise<{ equipo?: string | string[] }>;
}

export const metadata: Metadata = { title: "Plano" };

export default async function PlanPage({ params, searchParams }: Props) {
  const member = await requireMember();
  const id = parseProjectId((await params).id);
  if (id === null) notFound();
  const db = await createServerSupabase();
  const { equipo } = await searchParams;
  const canDraw = CAN_DRAW.includes(member.role);
  const [plan, learned, bring] = await Promise.all([
    loadPlan(db, id, member.orgId).catch((error: unknown) => {
      if (isUnreadable(error) || isInTrash(error)) return error;
      throw error;
    }),
    listLearned(db, member.orgId),
    typeof equipo === "string" && canDraw
      ? getProduct(db, member, equipo).catch((error: unknown) => {
          // Lo quitaron de la librería mientras tanto: el plano se abre igual, y se dice.
          if (error instanceof PlanError) return "gone" as const;
          throw error;
        })
      : null,
  ]);
  if (!plan) notFound();
  if (isInTrash(plan)) {
    return <TrashedPlan id={id} canRestore={CAN_TRASH.includes(member.role)} />;
  }
  if (plan instanceof PlanError) return <UnreadablePlan message={plan.message} />;

  const notes = learned.map((note) => note.text);
  const lastProposal = plan.proposals.at(-1);
  return (
    <PlanDesk
      canDraw={canDraw}
      bring={bring}
      learned={notes}
      lesson={await lessonFor(member.orgId, notes)}
      remember={remember}
      plan={{
        id: plan.id,
        name: plan.name,
        version: plan.current?.seq ?? 1,
        doc: plan.doc,
        base: plan.base,
        pendingId: plan.pendingId,
        canUndo: plan.canUndo,
        seen: viewOf(plan.current?.id ?? null, plan.pendingId),
        messages: plan.messages,
        versions: plan.versions,
        job: jobView(id),
        marker: markerOf({
          revision: plan.current,
          intent: plan.intents.at(-1),
          proposal: lastProposal,
        }),
      }}
    />
  );
}

/** Se llega con un enlace guardado o desde otra pantalla que quedó abierta. */
function TrashedPlan({ id, canRestore }: { id: string; canRestore: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <PageHeader current={null} />
      <main className="flex flex-1 flex-col">
        <StatusMessage
          title="Está en la papelera"
          actions={
            <>
              {canRestore ? (
                <ActionButton
                  action={restorePlan.bind(null, id)}
                  label="Recuperar este plano"
                  primary
                >
                  Recuperar
                </ActionButton>
              ) : null}
              <Button asChild size="lg" variant="outline">
                <Link href="/papelera">Ir a la papelera</Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link href="/planos">Ver mis planos</Link>
              </Button>
            </>
          }
        >
          <p>
            {canRestore
              ? "Este plano sigue guardado. Recupérelo para seguir con él."
              : "Este plano sigue guardado. Lo puede recuperar quien dibuja."}
          </p>
        </StatusMessage>
      </main>
    </div>
  );
}

/** Sin plano a la vista, sin conversación y sin exportar: nada que pueda pisar lo guardado. */
function UnreadablePlan({ message }: { message: string }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <PageHeader current={null} />
      <main className="flex flex-1 flex-col">
        <StatusMessage
          title="No puedo abrir este plano"
          actions={
            <Button asChild size="lg">
              <Link href="/planos">Ver mis planos</Link>
            </Button>
          }
        >
          <p>{message}</p>
        </StatusMessage>
      </main>
    </div>
  );
}
