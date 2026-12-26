import type { Metadata } from "next";

import { FolderTile } from "../../../../components/folders/folder-tile";
import { PlanCard } from "../../../../components/folders/plan-card";
import { LinkButton, PageHead } from "../../../../components/menu/parts";
import { PlanFilter } from "../../../../components/plan/plan-filter";
import { CAN_DRAW, CAN_TRASH } from "../../../../lib/auth/roles";
import { requireMember } from "../../../../lib/auth/session";
import { myFolders } from "../../../../lib/folders/mine";
import { factsOf } from "../../../../lib/plans/facts";
import { byLastChange } from "../../../../lib/plans/home";
import { myPlans } from "../../../../lib/plans/mine";

export const metadata: Metadata = { title: "Mis planos" };

export default async function PlansPage() {
  const member = await requireMember();
  const canDraw = CAN_DRAW.includes(member.role);
  const canTrash = CAN_TRASH.includes(member.role);
  const [mine, found] = await Promise.all([myPlans(), myFolders()]);
  const plans = byLastChange(mine);
  // null: la base todavía no tiene proyectos, y todo se ve como planos sueltos.
  const folders = found ?? [];
  const canStart = canDraw || (canTrash && found !== null);
  const now = new Date();
  return (
    <>
      <PageHead
        title="Mis planos"
        text={plans.length > 0 ? "El último que se cambió va primero." : undefined}
      >
        {canStart && plans.length + folders.length > 0 ? (
          <LinkButton href={canDraw ? "/planos/nuevo" : "/planos/proyecto/nuevo"} icon="plus">
            {!canDraw ? "Nuevo proyecto" : found ? "Nuevo" : "Nuevo plano"}
          </LinkButton>
        ) : null}
      </PageHead>
      {plans.length + folders.length === 0 ? (
        <div className="bg-sheet shadow-card flex flex-col items-start gap-3 rounded-xl p-6">
          <h2 className="text-lg font-semibold">Todavía no hay planos</h2>
          <p className="max-w-prose">
            Sáquele una foto a un croquis, cuénteme qué es y lo paso a plano con sus medidas.
          </p>
          {canDraw ? (
            <LinkButton href="/planos/nuevo" icon="plus">
              Nuevo plano
            </LinkButton>
          ) : (
            <p className="text-ink-soft">Su cuenta puede ver planos, pero no crearlos.</p>
          )}
        </div>
      ) : (
        <div className="space-y-8">
          {folders.length > 0 ? (
            <section aria-labelledby="proyectos">
              <h2 id="proyectos" className="mb-3 text-lg font-semibold">
                Proyectos
              </h2>
              <ul className="grid grid-cols-1 gap-3 min-[460px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {folders.map((folder) => (
                  <li key={folder.id}>
                    <FolderTile
                      folder={folder}
                      plans={plans.filter((plan) => plan.folderId === folder.id)}
                      now={now}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {plans.length > 0 ? (
            <section aria-labelledby={folders.length > 0 ? "sueltos" : undefined}>
              {folders.length > 0 ? (
                <h2 id="sueltos" className="mb-3 text-lg font-semibold">
                  Planos sueltos
                </h2>
              ) : null}
              <PlanFilter
                items={plans.map((plan) => {
                  const folder = folders.find(({ id }) => id === plan.folderId);
                  return {
                    id: plan.id,
                    inside: folder !== undefined,
                    text: [
                      plan.name,
                      folder?.name ?? "",
                      ...factsOf(plan).rooms,
                      plan.lastSaid ?? "",
                    ].join(" "),
                    card: (
                      <PlanCard
                        plan={plan}
                        at={plan.folderId}
                        now={now}
                        folders={folders}
                        canEdit={canTrash}
                      />
                    ),
                  };
                })}
              />
            </section>
          ) : null}
        </div>
      )}
    </>
  );
}
