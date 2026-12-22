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
      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        <div className="space-y-1">
          <h1 className="font-plan text-4xl leading-tight font-medium">Nuevo plano</h1>
          <p className="text-ink-soft text-lg">
            Una foto del croquis y unas palabras. Yo le propongo el plano y le pregunto lo que no
            entienda.
          </p>
        </div>
        <NewPlanForm />
      </main>
    </>
  );
}
