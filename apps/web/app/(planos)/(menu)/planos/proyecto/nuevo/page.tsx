import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { FichaForm } from "../../../../../../components/folders/ficha-form";
import { StartChoice } from "../../../../../../components/folders/start-choice";
import { PageHead } from "../../../../../../components/menu/parts";
import { CAN_TRASH } from "../../../../../../lib/auth/roles";
import { requireMember } from "../../../../../../lib/auth/session";
import { myFolders } from "../../../../../../lib/folders/mine";

export const metadata: Metadata = { title: "Proyecto nuevo" };

export default async function NewFolderPage() {
  const member = await requireMember();
  // null: la base todavía no tiene proyectos.
  if (!CAN_TRASH.includes(member.role) || (await myFolders()) === null) redirect("/planos");
  return (
    <>
      <PageHead
        title="Nuevo"
        text="Junte en un proyecto los planos y documentos de un mismo local."
      />
      <StartChoice at="folder" />
      <div className="bg-sheet shadow-card max-w-2xl p-4">
        <FichaForm />
      </div>
    </>
  );
}
