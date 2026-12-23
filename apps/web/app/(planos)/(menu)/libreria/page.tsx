import type { Metadata } from "next";

import { LibraryView } from "../../../../components/library/library-view";
import { countText } from "../../../../components/library/say";
import { LinkButton, PageHead } from "../../../../components/menu/parts";
import { CAN_DRAW } from "../../../../lib/auth/roles";
import { requireMember } from "../../../../lib/auth/session";
import { listProducts } from "../../../../lib/library/store";
import { createServerSupabase } from "../../../../lib/supabase/server";

export const metadata: Metadata = { title: "Librería" };

export default async function LibraryPage() {
  const member = await requireMember();
  const canDraw = CAN_DRAW.includes(member.role);
  const products = await listProducts(await createServerSupabase(), member);
  return (
    <>
      <PageHead title="Librería" text={countText(products)}>
        {canDraw ? (
          <>
            <LinkButton href="/libreria/proveedores" outline>
              Proveedores
            </LinkButton>
            <LinkButton href="/libreria/buscar" icon="search">
              Buscar un equipo
            </LinkButton>
          </>
        ) : null}
      </PageHead>
      <LibraryView products={products} canDraw={canDraw} />
    </>
  );
}
