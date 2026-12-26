import type { Metadata } from "next";

import { RestoreFolder } from "../../../../components/folders/folder-actions";
import { ActionButton, ConfirmButton } from "../../../../components/menu/action-buttons";
import { LinkButton, PageHead } from "../../../../components/menu/parts";
import { PlanCover } from "../../../../components/menu/plan-tile";
import { CAN_DELETE_PROJECTS, CAN_TRASH } from "../../../../lib/auth/roles";
import { requireMember } from "../../../../lib/auth/session";
import { myTrashedFolders } from "../../../../lib/folders/mine";
import { factsOf } from "../../../../lib/plans/facts";
import { listTrash, MAX_PLANS } from "../../../../lib/plans/list";
import { when } from "../../../../lib/plans/when";
import { createServerSupabase } from "../../../../lib/supabase/server";
import { deletePlan, restorePlan } from "../../papelera/actions";

export const metadata: Metadata = { title: "Papelera" };

export default async function TrashPage() {
  const member = await requireMember();
  const canRestore = CAN_TRASH.includes(member.role);
  const canDelete = CAN_DELETE_PROJECTS.includes(member.role);
  const [plans, trashed] = await Promise.all([
    createServerSupabase().then((db) => listTrash(db)),
    myTrashedFolders(),
  ]);
  const folders = trashed ?? [];
  const now = new Date();
  return (
    <>
      <PageHead
        title="Papelera"
        text="Lo que sacó de su lista. Se queda aquí, con todas sus versiones, y se puede recuperar cuando quiera."
      />
      {folders.length > 0 ? (
        <section aria-labelledby="proyectos" className="mb-8">
          <h2 id="proyectos" className="mb-3 text-lg font-semibold">
            Proyectos
          </h2>
          <ul className="grid grid-cols-1 gap-3 min-[460px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {folders.map((folder) => (
              <li key={folder.id} className="bg-sheet shadow-card flex flex-col gap-1 p-3">
                <h3 className="line-clamp-2 leading-snug font-medium">{folder.name}</h3>
                <p className="text-ink-soft text-sm">
                  {folder.planIds.length > 0
                    ? "Sus planos quedaron sueltos. Al recuperarlo vuelven a él, con sus documentos."
                    : "Al recuperarlo vuelve con sus documentos."}
                </p>
                <div className="mt-auto pt-3">
                  {canDelete ? (
                    <RestoreFolder id={folder.id} name={folder.name} />
                  ) : (
                    <p className="text-sm">Lo puede recuperar el operador o el dueño.</p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {plans.length === 0 && folders.length > 0 ? null : plans.length === 0 ? (
        <div className="bg-sheet shadow-card flex flex-col items-start gap-3 rounded-xl p-6">
          <h2 className="text-lg font-semibold">La papelera está vacía</h2>
          <p className="max-w-prose">
            {canRestore
              ? "En «Mis planos», cada plano tiene un botón con un basurero para mandarlo aquí."
              : "Aquí aparecen los planos que alguien saca de la lista."}
          </p>
          <LinkButton href="/planos" icon="folder">
            Ver mis planos
          </LinkButton>
        </div>
      ) : (
        <>
          <ul className="grid grid-cols-1 gap-3 min-[460px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {plans.map((plan) => {
              const { drawing, text } = factsOf(plan);
              return (
                <li
                  key={plan.id}
                  className="bg-sheet shadow-card flex flex-col overflow-hidden rounded-xl"
                >
                  <PlanCover plan={plan} drawing={drawing} />
                  <div className="flex flex-1 flex-col gap-0.5 px-3 pt-2.5 pb-3">
                    <h2 className="line-clamp-2 leading-snug font-medium">{plan.name}</h2>
                    <p className="text-ink-soft text-sm">{text.join(" · ")}</p>
                    <p className="text-ink-soft text-sm">
                      En la papelera desde {when(plan.trashedAt, now)}
                    </p>
                    <div className="mt-auto space-y-2 pt-3">
                      {canRestore ? (
                        <ActionButton
                          action={restorePlan.bind(null, plan.id)}
                          label={`Recuperar: ${plan.name}`}
                        >
                          Recuperar
                        </ActionButton>
                      ) : null}
                      {canDelete && plan.empty ? (
                        <ConfirmButton
                          action={deletePlan.bind(null, plan.id)}
                          label={`Borrar para siempre: ${plan.name}`}
                          title={`¿Borrar «${plan.name}» para siempre?`}
                          text="Esto no se puede deshacer. El plano no se va a poder recuperar."
                          confirm="Borrar para siempre"
                          danger
                          className="text-redline hover:bg-redline-soft min-h-11 w-full rounded-lg px-3 font-medium"
                        >
                          Borrar para siempre
                        </ConfirmButton>
                      ) : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="text-ink-soft mt-4 max-w-prose space-y-1 text-sm">
            {canDelete && plans.some((plan) => !plan.empty) ? (
              <p>
                Un plano con versiones o archivos guardados no se puede borrar para siempre: se
                queda aquí, fuera de su lista.
              </p>
            ) : null}
            {plans.length === MAX_PLANS ? (
              <p>
                Se muestran los últimos {MAX_PLANS}. Los demás siguen guardados: con su dirección se
                pueden recuperar.
              </p>
            ) : null}
          </div>
        </>
      )}
    </>
  );
}
