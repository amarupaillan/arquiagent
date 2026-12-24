import { z } from "zod";

import { jsonError } from "../../../../../../lib/http";
import { connectAccount, disconnectAccount } from "../../../../../../lib/library/portal/service";
import { withDrawer } from "../../../../../../lib/plans/api";

interface Context {
  params: Promise<{ sitio: string }>;
}
const Body = z.strictObject({
  user: z.string().trim().min(1).max(200),
  // La clave va tal cual: un espacio puede ser parte de ella.
  password: z.string().min(1).max(200),
  login: z.string().trim().min(4).max(2000),
});

/** Guarda o reemplaza la cuenta de un proveedor. La respuesta no trae el usuario ni la clave. */
export async function PUT(request: Request, context: Context): Promise<Response> {
  return withDrawer(async ({ db, member }) => {
    const body = Body.safeParse(await request.json().catch(() => null));
    if (!body.success) {
      return jsonError(400, "INVALID", "Escriba el usuario, la clave y la página de ingreso.");
    }
    const { sitio } = await context.params;
    return Response.json({ desk: await connectAccount(db, member, sitio, body.data) });
  });
}

/** Borra el usuario y la clave. */
export async function DELETE(_request: Request, context: Context): Promise<Response> {
  return withDrawer(async ({ db, member }) =>
    Response.json({ desk: await disconnectAccount(db, member, (await context.params).sitio) }),
  );
}
