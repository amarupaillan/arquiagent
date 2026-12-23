import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { PageHead } from "../../../../../components/menu/parts";
import { NewPlanForm } from "../../../../../components/plan/new-plan-form";
import { CAN_DRAW } from "../../../../../lib/auth/roles";
import { requireMember } from "../../../../../lib/auth/session";

export const metadata: Metadata = { title: "Nuevo plano" };

export default async function NewPlanPage() {
  const member = await requireMember();
  if (!CAN_DRAW.includes(member.role)) redirect("/planos");
  return (
    <>
      <PageHead
        title="Nuevo plano"
        text="Una foto del croquis y unas palabras, o el PDF o DXF de su CAD. Le propongo el plano y le pregunto lo que no entienda."
      />
      <NewPlanForm />
    </>
  );
}
