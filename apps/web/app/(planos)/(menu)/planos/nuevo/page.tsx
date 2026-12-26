import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { StartChoice } from "../../../../../components/folders/start-choice";
import { PageHead } from "../../../../../components/menu/parts";
import { NewPlanForm } from "../../../../../components/plan/new-plan-form";
import { CAN_DRAW } from "../../../../../lib/auth/roles";
import { requireMember } from "../../../../../lib/auth/session";
import { myFolders } from "../../../../../lib/folders/mine";

export const metadata: Metadata = { title: "Nuevo plano" };

export default async function NewPlanPage({
  searchParams,
}: {
  searchParams: Promise<{ proyecto?: string | string[] }>;
}) {
  const [member, { proyecto }] = await Promise.all([requireMember(), searchParams]);
  if (!CAN_DRAW.includes(member.role)) redirect("/planos");
  const folders = await myFolders();
  const folder = folders?.find(({ id }) => id === proyecto);
  // Un proyecto que ya no está: mejor avisar en la lista que dejar el plano suelto sin decirlo.
  if (proyecto !== undefined && !folder) redirect("/planos");
  return (
    <>
      <PageHead
        title="Nuevo plano"
        text="Una foto del croquis y unas palabras, o el plano de su CAD. Le propongo el plano y le pregunto lo que no entienda."
      />
      {folder ? (
        <p className="border-ink bg-sheet mb-5 border px-4 py-3">
          Este plano queda en el proyecto <strong>{folder.name}</strong>.
        </p>
      ) : folders ? (
        <StartChoice at="plan" />
      ) : null}
      <NewPlanForm {...(folder ? { folder: folder.id } : {})} />
    </>
  );
}
