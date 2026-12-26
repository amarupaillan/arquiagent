import { trashPlan } from "../../app/(planos)/papelera/actions";
import type { PlanCard as Plan } from "../../lib/plans/list";
import { ConfirmButton } from "../menu/action-buttons";
import { MenuIcon } from "../menu/icons";
import { PlanTile } from "../menu/plan-tile";
import { type FolderName, MovePlan } from "./move-plan";

const CORNER =
  "text-ink-soft hover:text-ink grid size-11 place-items-center rounded-lg bg-field hover:bg-paper-deep";

/** Un plano con lo que se puede hacer con él desde una lista. */
export function PlanCard({
  plan,
  at,
  now,
  folders,
  canEdit,
}: {
  plan: Plan;
  at: string | null;
  now: Date;
  /** Vacía si no hay a dónde moverlo. */
  folders: readonly FolderName[];
  canEdit: boolean;
}) {
  if (!canEdit) return <PlanTile plan={plan} now={now} />;
  return (
    <div className="relative h-full">
      <PlanTile plan={plan} now={now} />
      <div className="absolute top-1.5 right-1.5 flex gap-1.5">
        {folders.length > 0 ? (
          <MovePlan
            plan={{ id: plan.id, name: plan.name }}
            at={at}
            folders={folders.map(({ id, name }) => ({ id, name }))}
            className={CORNER}
          />
        ) : null}
        <ConfirmButton
          action={trashPlan.bind(null, plan.id)}
          label={`Mandar a la papelera: ${plan.name}`}
          title={`¿Mandar «${plan.name}» a la papelera?`}
          text="Sale de sus planos y se puede recuperar cuando quiera. No se borra nada."
          confirm="Mandar a la papelera"
          className={CORNER}
        >
          <MenuIcon name="trash" />
        </ConfirmButton>
      </div>
    </div>
  );
}
