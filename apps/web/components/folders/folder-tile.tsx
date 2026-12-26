import Link from "next/link";

import type { Folder } from "../../lib/folders/types";
import { factsOf } from "../../lib/plans/facts";
import type { PlanCard } from "../../lib/plans/list";
import { when } from "../../lib/plans/when";
import { MenuIcon } from "../menu/icons";
import { PlanCover } from "../menu/plan-tile";

export const planCount = (count: number): string =>
  count === 0 ? "Sin planos todavía" : count === 1 ? "1 plano" : `${count} planos`;

/** Tarjeta de un proyecto: el dibujo del plano que cambió último, el nombre y cuántos planos trae. */
export function FolderTile({
  folder,
  plans,
  now,
}: {
  folder: Folder;
  /** Los suyos, del último que cambió al más antiguo. */
  plans: readonly PlanCard[];
  now: Date;
}) {
  const [last] = plans;
  return (
    <Link
      href={`/planos/proyecto/${folder.id}`}
      className="bg-sheet shadow-card hover:shadow-lift flex h-full flex-col overflow-hidden rounded-xl transition-shadow"
    >
      {last ? (
        <PlanCover plan={last} drawing={factsOf(last).drawing} />
      ) : (
        <div className="cover text-ink-soft grid aspect-[16/10] place-items-center">
          <MenuIcon name="folder" className="size-10" />
        </div>
      )}
      <div className="flex flex-1 flex-col gap-0.5 px-3 pt-2.5 pb-3">
        <p className="flex items-start gap-2 leading-snug font-medium">
          <MenuIcon name="folder" className="mt-0.5 size-[18px]" />
          <span className="line-clamp-2">{folder.name}</span>
        </p>
        <p className="text-ink-soft text-sm">{planCount(plans.length)}</p>
        <p className="text-ink-soft mt-auto pt-2 text-sm">
          {when(last?.updatedAt ?? folder.createdAt, now)}
        </p>
      </div>
    </Link>
  );
}
