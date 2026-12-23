import type { PlanDoc } from "@arquiagent/plan-contract";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { SheetsDesk } from "../../../../../components/drawings/sheets-desk";
import { CAN_DRAW } from "../../../../../lib/auth/roles";
import { requireMember } from "../../../../../lib/auth/session";
import { isUnreadable } from "../../../../../lib/plans/doc";
import { isInTrash } from "../../../../../lib/plans/errors";
import { chileanDate } from "../../../../../lib/plans/sheet-file";
import { loadPlan } from "../../../../../lib/plans/store";
import { parseProjectId } from "../../../../../lib/project-id";
import { hasPlan } from "../../../../../lib/sketch/prompt";
import { createServerSupabase } from "../../../../../lib/supabase/server";

export const metadata: Metadata = { title: "Láminas" };

/** Elevaciones, cortes y fabricación. Siempre de la última versión guardada, nunca de una propuesta. */
export default async function SheetsPage({ params }: { params: Promise<{ id: string }> }) {
  const member = await requireMember();
  const id = parseProjectId((await params).id);
  if (id === null) notFound();
  const db = await createServerSupabase();
  const plan = await loadPlan(db, id, member.orgId).catch((error: unknown) => {
    // La mesa ya sabe explicar las dos cosas.
    if (isUnreadable(error) || isInTrash(error)) return "explained" as const;
    throw error;
  });
  if (plan === null) notFound();
  if (plan === "explained" || !plan.current || !hasPlan(plan.base)) redirect(`/planos/${id}`);
  const saved = plan.versions.find((v) => v.id === plan.current?.id);
  return (
    <SheetsDesk
      planId={id}
      name={plan.name}
      versionId={plan.current.id}
      version={plan.current.seq}
      date={saved?.at ? chileanDate(new Date(saved.at)) : ""}
      doc={plan.base as PlanDoc}
      pending={plan.pendingId !== null}
      canDownload={CAN_DRAW.includes(member.role)}
    />
  );
}
