import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { SupplierDesks } from "../../../../../components/library/supplier-desks";
import { LinkButton, PageHead } from "../../../../../components/menu/parts";
import { CAN_DRAW } from "../../../../../lib/auth/roles";
import { requireMember } from "../../../../../lib/auth/session";
import { allDesks, type SupplierDesk } from "../../../../../lib/library/portal/service";
import { suggestedFor } from "../../../../../lib/library/supplier-store";
import { PlanError } from "../../../../../lib/plans/errors";
import { createServerSupabase } from "../../../../../lib/supabase/server";

export const metadata: Metadata = { title: "Proveedores" };

export default async function SuppliersPage() {
  const member = await requireMember();
  if (!CAN_DRAW.includes(member.role)) redirect("/libreria");
  let desks: SupplierDesk[] = [];
  let problem: string | null = null;
  try {
    desks = await allDesks(await createServerSupabase(), member);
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
    </>
  );
}
