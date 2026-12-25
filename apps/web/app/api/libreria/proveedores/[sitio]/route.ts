import { dropSupplier } from "../../../../../lib/library/portal/service";
import { withDrawer } from "../../../../../lib/plans/api";

/** Quita una empresa de la lista. Su sitio deja de estar permitido y se borra su clave. */
export async function DELETE(
  _request: Request,
  context: { params: Promise<{ sitio: string }> },
): Promise<Response> {
  return withDrawer(async ({ db, member }) => {
    await dropSupplier(db, member, (await context.params).sitio);
    return new Response(null, { status: 204 });
  });
}
