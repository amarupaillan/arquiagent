import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { NewPlanForm } from "../../../../components/plan/new-plan-form";
import { PageHeader } from "../../../../components/plan/page-header";
import { CAN_DRAW } from "../../../../lib/auth/roles";
import { requireMember } from "../../../../lib/auth/session";

export const metadata: Metadata = { title: "Nuevo plano" };

export default async function NewPlanPage() {
  const member = await requireMember();
  if (!CAN_DRAW.includes(member.role)) redirect("/planos");
  return (
    <>
      <PageHeader current="planos" />
      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 lg:px-8">
        <h1 className="text-2xl font-semibold">Nuevo plano</h1>
        <NewPlanForm />
      </main>
    </>
  );
}
