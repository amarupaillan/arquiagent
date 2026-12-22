import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { Finder } from "../../../../../components/library/finder";
import { LinkButton, PageHead } from "../../../../../components/menu/parts";
import { CAN_DRAW } from "../../../../../lib/auth/roles";
import { requireMember } from "../../../../../lib/auth/session";
import { outside } from "../../../../../lib/library/outside";
import { listSuppliers, suggestedFor } from "../../../../../lib/library/supplier-store";
import { parseProjectId } from "../../../../../lib/project-id";
import { createServerSupabase } from "../../../../../lib/supabase/server";

export const metadata: Metadata = { title: "Buscar un equipo" };

interface Props {
  searchParams: Promise<{ q?: string | string[]; plano?: string | string[] }>;
}
const one = (value: string | string[] | undefined): string =>
  (Array.isArray(value) ? value[0] : value) ?? "";

export default async function FinderPage({ searchParams }: Props) {
  const member = await requireMember();
  if (!CAN_DRAW.includes(member.role)) redirect("/libreria");
  const { q, plano } = await searchParams;
  const planId = parseProjectId(one(plano));
  const suppliers = await listSuppliers(await createServerSupabase(), member);
  return (
    <>
      <PageHead
        title="Buscar un equipo"
        text="Por su nombre, hablando o con una foto. Usted elige cuál se guarda."
      >
        {planId ? (
          <LinkButton href={`/planos/${planId}`} icon="back" outline>
            Volver al plano
          </LinkButton>
        ) : (
          <LinkButton href="/libreria" icon="back" outline>
            Librería
          </LinkButton>
        )}
      </PageHead>
      <Finder
        connected={outside(member).web !== null}
        suppliers={suppliers}
        suggested={suggestedFor(suppliers)}
        first={one(q).slice(0, 200)}
        planId={planId}
      />
    </>
  );
}
