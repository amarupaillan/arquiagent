import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { EquipmentGoal } from "../../../../../components/library/equipment-goal";
import { HandFiles } from "../../../../../components/library/hand-files";
import { SupplierDesks } from "../../../../../components/library/supplier-desks";
import { LinkButton, PageHead } from "../../../../../components/menu/parts";
import { CAN_DRAW } from "../../../../../lib/auth/roles";
import { requireMember } from "../../../../../lib/auth/session";
import { allDesks, type SupplierDesk } from "../../../../../lib/library/portal/service";
import { type Goal, goalOf } from "../../../../../lib/library/goal";
import { knownOf } from "../../../../../lib/library/intake/known";
import type { Known } from "../../../../../lib/library/intake/sort";
import { pendingOf } from "../../../../../lib/library/sheets";
import { listProducts } from "../../../../../lib/library/store";
import { suggestedFor } from "../../../../../lib/library/supplier-store";
import { PlanError } from "../../../../../lib/plans/errors";
import { createServerSupabase } from "../../../../../lib/supabase/server";

export const metadata: Metadata = { title: "Proveedores" };

export default async function SuppliersPage() {
  const member = await requireMember();
  if (!CAN_DRAW.includes(member.role)) redirect("/libreria");
  let desks: SupplierDesk[] = [];
  let goal: Goal | null = null;
  let toAdd = 0;
  let known: Known[] | null = null;
  let problem: string | null = null;
  try {
    const db = await createServerSupabase();
    const products = await listProducts(db, member);
    const { fresh, lacking } = pendingOf(products);
    known = knownOf(products);
    toAdd = fresh.length + lacking.length;
    // Aunque las cuentas no se puedan abrir, el avance se muestra.
    goal = goalOf(products);
    desks = await allDesks(db, member);
    const written = new Set(
      desks.filter(({ account }) => account.permission).map(({ site }) => site),
    );
    goal = goalOf(products, (site) => written.has(site));
  } catch (error) {
    if (!(error instanceof PlanError)) throw error;
    problem = error.message;
  }
  return (
    <>
      <PageHead
        title="Proveedores"
        text="Traiga los equipos de cada empresa. Usted elige cuáles se guardan."
      >
        <LinkButton href="/libreria" icon="back" outline>
          Librería
        </LinkButton>
      </PageHead>
      {problem ? (
        <p role="alert">{problem}</p>
      ) : (
        <SupplierDesks first={desks} suggested={suggestedFor(desks)} />
      )}
      {known ? (
        <div className="mt-4">
          <HandFiles known={known} />
        </div>
      ) : null}
      {goal ? (
        <div className="mt-4">
          <EquipmentGoal goal={goal} toAdd={toAdd} />
        </div>
      ) : null}
    </>
  );
}
