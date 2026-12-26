import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ProductSheet } from "../../../../../components/library/product-sheet";
import { makerOf } from "../../../../../components/library/say";
import { LinkButton, PageHead } from "../../../../../components/menu/parts";
import { CAN_DRAW } from "../../../../../lib/auth/roles";
import { requireMember } from "../../../../../lib/auth/session";
import { filesFor } from "../../../../../lib/library/intake/keep";
import { getProduct } from "../../../../../lib/library/store";
import { symbolFor } from "../../../../../lib/library/symbol-store";
import { PlanError } from "../../../../../lib/plans/errors";
import { factsOf } from "../../../../../lib/plans/facts";
import { byLastChange } from "../../../../../lib/plans/home";
import { myPlans } from "../../../../../lib/plans/mine";
import { createServerSupabase } from "../../../../../lib/supabase/server";

export const metadata: Metadata = { title: "Ficha" };

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const member = await requireMember();
  const id = decodeURIComponent((await params).id);
  const [product, plans] = await Promise.all([
    getProduct(await createServerSupabase(), member, id).catch((error: unknown) => {
      if (error instanceof PlanError && error.status === 404) return null;
      throw error;
    }),
    myPlans(),
  ]);
  if (!product) notFound();
  const files = product.generic
    ? []
    : await filesFor(await createServerSupabase(), member, product.id).catch(() => []);
  const symbol = product.generic
    ? null
    : await symbolFor(await createServerSupabase(), member, product.id).catch(() => null);
  const recent = byLastChange(plans);
  const link = ({ id, name }: { id: string; name: string }) => ({ id, name });
  return (
    <>
      <PageHead named title={product.name} text={makerOf(product)}>
        <LinkButton href="/libreria" icon="back" outline>
          Librería
        </LinkButton>
      </PageHead>
      <ProductSheet
        product={product}
        files={files}
        symbol={symbol?.symbol ?? null}
        canDraw={CAN_DRAW.includes(member.role)}
        plans={recent.filter((plan) => factsOf(plan).drawing !== null).map(link)}
        usedIn={recent
          .filter(({ doc }) =>
            Object.values(doc?.equipment ?? {}).some(
              (piece) => piece.catalog_id === product.id || piece.library_id === product.id,
            ),
          )
          .map(link)}
      />
    </>
  );
}
