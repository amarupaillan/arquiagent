import { forgetSupplier } from "../../../../../lib/library/portal/service";
import { removeSupplier } from "../../../../../lib/library/supplier-store";
import { withDrawer } from "../../../../../lib/plans/api";

/** Quita una empresa de la lista. Su sitio deja de estar permitido y se borra su clave. */
export async function DELETE(
  _request: Request,
  context: { params: Promise<{ sitio: string }> },
): Promise<Response> {
  return withDrawer(async ({ db, member }) => {
    const { sitio } = await context.params;
    await removeSupplier(db, member, sitio);
    await forgetSupplier(member, sitio);
    return new Response(null, { status: 204 });
  });
}
