import { planDrawing } from "@arquiagent/plan-core";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { PageHeader } from "../../../../components/plan/page-header";
import { Workspace } from "../../../../components/plan/workspace";
import { StatusMessage } from "../../../../components/status-page";
import { Button } from "../../../../components/ui/button";
import { CAN_DRAW } from "../../../../lib/auth/roles";
import { requireMember } from "../../../../lib/auth/session";
import { isUnreadable } from "../../../../lib/plans/doc";
import { PlanError } from "../../../../lib/plans/errors";
import { jobView } from "../../../../lib/plans/jobs";
import { markerOf } from "../../../../lib/plans/marker";
import { listLearned, loadPlan } from "../../../../lib/plans/store";
import { removedShapes } from "../../../../lib/plans/removed";
import { viewOf } from "../../../../lib/plans/state";
import { parseProjectId } from "../../../../lib/project-id";
import { hasPlan } from "../../../../lib/sketch/prompt";
import { createServerSupabase } from "../../../../lib/supabase/server";
import { remember } from "../../aprendido/actions";

interface Props {
  params: Promise<{ id: string }>;
}

export const metadata: Metadata = { title: "Plano" };

export default async function PlanPage({ params }: Props) {
  const member = await requireMember();
  const id = parseProjectId((await params).id);
  if (id === null) notFound();
  const db = await createServerSupabase();
  const [plan, learned] = await Promise.all([
    loadPlan(db, id).catch((error: unknown) => {
      if (isUnreadable(error)) return error;
      throw error;
    }),
    listLearned(db),
  ]);
  if (!plan) notFound();
  if (plan instanceof PlanError) return <UnreadablePlan message={plan.message} />;

  const drawing = hasPlan(plan.doc) ? planDrawing(plan.doc) : null;
  const lastProposal = plan.proposals.at(-1);
  return (
    <Workspace
      canDraw={CAN_DRAW.includes(member.role)}
      learned={learned.map((note) => note.text)}
      remember={remember}
      plan={{
        id: plan.id,
        name: plan.name,
        version: plan.current?.seq ?? 1,
        drawing,
        changed: plan.changed,
        ghosts: plan.pendingId === null ? null : removedShapes(plan.base, plan.doc),
        pending: plan.pendingId !== null,
        canUndo: plan.canUndo,
        seen: viewOf(plan.current?.id ?? null, plan.pendingId),
        messages: plan.messages,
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
