import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { SupplierDesks } from "../../../../../components/library/supplier-desks";
import { LinkButton, PageHead } from "../../../../../components/menu/parts";
import { CAN_DRAW } from "../../../../../lib/auth/roles";
import { requireMember } from "../../../../../lib/auth/session";
import { allDesks } from "../../../../../lib/library/portal/service";
import { suggestedFor } from "../../../../../lib/library/supplier-store";
import { createServerSupabase } from "../../../../../lib/supabase/server";

export const metadata: Metadata = { title: "Proveedores" };

export default async function SuppliersPage() {
  const member = await requireMember();
  if (!CAN_DRAW.includes(member.role)) redirect("/libreria");
  const desks = await allDesks(await createServerSupabase(), member);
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
      <SupplierDesks first={desks} suggested={suggestedFor(desks)} />
    </>
  );
}
