import { z } from "zod";

import { jsonError } from "../../../../lib/http";
import { changeProduct, DimsInput, removeProduct } from "../../../../lib/library/store";
import { withDrawer } from "../../../../lib/plans/api";

type Context = { params: Promise<{ id: string }> };

const Body = z
  .strictObject({
    name: z.string().trim().min(1).max(120).optional(),
    dims: DimsInput.optional(),
    confirmed: z.literal(true).optional(),
  })
  .refine((body) => Object.keys(body).length > 0);

const missing = (): Response => jsonError(404, "NOT_FOUND", "Ese producto no está.");

/** Corrige el nombre o las medidas, o confirma que están revisadas. */
export async function PATCH(request: Request, context: Context): Promise<Response> {
  return withDrawer(async ({ db, member }) => {
    const id = z.uuid().safeParse((await context.params).id);
    if (!id.success) return missing();
    const body = Body.safeParse(await request.json().catch(() => null));
    if (!body.success) return jsonError(400, "INVALID", "Revise el nombre y las medidas.");
    return Response.json({ product: await changeProduct(db, member, id.data, body.data) });
  });
}

/** Saca un producto de la librería. Lo que ya está en un plano no cambia. */
export async function DELETE(_request: Request, context: Context): Promise<Response> {
  return withDrawer(async ({ db, member }) => {
    const id = z.uuid().safeParse((await context.params).id);
    if (!id.success) return missing();
    await removeProduct(db, member, id.data);
    return new Response(null, { status: 204 });
  });
}
