import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { FolderDocuments } from "../../../../../../components/folders/documents";
import { Ficha } from "../../../../../../components/folders/ficha";
import { TrashFolder } from "../../../../../../components/folders/folder-actions";
import { planCount } from "../../../../../../components/folders/folder-tile";
import { BringPlan } from "../../../../../../components/folders/move-plan";
import { BackLink } from "../../../../../../components/menu/back-link";
import { LinkButton, PageHead } from "../../../../../../components/menu/parts";
import { PlanCard } from "../../../../../../components/folders/plan-card";
import { CAN_DELETE_PROJECTS, CAN_DRAW, CAN_TRASH } from "../../../../../../lib/auth/roles";
import { requireMember } from "../../../../../../lib/auth/session";
import { myDocuments, myFolders } from "../../../../../../lib/folders/mine";
import { byLastChange } from "../../../../../../lib/plans/home";
import { myPlans } from "../../../../../../lib/plans/mine";

export const metadata: Metadata = { title: "Proyecto" };

export default async function FolderPage({ params }: { params: Promise<{ id: string }> }) {
  const [member, { id }] = await Promise.all([requireMember(), params]);
  const [folders, all] = await Promise.all([myFolders(), myPlans()]);
  const folder = folders?.find((item) => item.id === id);
  if (!folders || !folder) notFound();
  const documents = await myDocuments(folder.id);
  const plans = byLastChange(all.filter((plan) => plan.folderId === folder.id));
  const canDraw = CAN_DRAW.includes(member.role);
  const canEdit = CAN_TRASH.includes(member.role);
  const now = new Date();
  return (
    <>
      <BackLink href="/planos">Mis planos</BackLink>
      <PageHead named title={folder.name} text={`Proyecto · ${planCount(plans.length)}`}>
        {canDraw ? (
          <LinkButton href={`/planos/nuevo?proyecto=${folder.id}`} icon="plus">
            Nuevo plano en este proyecto
          </LinkButton>
        ) : null}
      </PageHead>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 gap-5">
          <section aria-label="Planos del proyecto" className="space-y-4">
            {plans.length > 0 ? (
              <ul className="grid grid-cols-1 gap-3 min-[460px]:grid-cols-2 xl:grid-cols-3">
                {plans.map((plan) => (
                  <li key={plan.id}>
                    <PlanCard
                      plan={plan}
                      at={folder.id}
                      now={now}
                      folders={folders}
                      canEdit={canEdit}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="bg-sheet shadow-card p-4">
                Todavía no hay planos en este proyecto. Haga uno nuevo o traiga uno que ya tenga.
              </p>
            )}
            {canEdit ? (
              <BringPlan
                folderId={folder.id}
                loose={byLastChange(all)
                  .filter((plan) => plan.folderId === null)
                  .map(({ id: planId, name }) => ({ id: planId, name }))}
              />
            ) : null}
          </section>
        </div>
        <div className="min-w-0 max-lg:order-first">
          <Ficha folder={folder} canEdit={canEdit} />
        </div>
      </div>
      <div className="mt-5">
        <FolderDocuments folderId={folder.id} documents={documents} canEdit={canEdit} />
      </div>
      {CAN_DELETE_PROJECTS.includes(member.role) ? (
        <div className="mt-5">
          <TrashFolder id={folder.id} name={folder.name} />
        </div>
      ) : null}
    </>
  );
}
