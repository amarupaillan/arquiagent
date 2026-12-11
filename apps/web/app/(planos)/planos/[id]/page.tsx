import { planDrawing } from "@arquiagent/plan-core";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Workspace } from "../../../../components/plan/workspace";
import { CAN_DRAW } from "../../../../lib/auth/roles";
import { requireMember } from "../../../../lib/auth/session";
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
  const [plan, learned] = await Promise.all([loadPlan(db, id), listLearned(db)]);
  if (!plan) notFound();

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
