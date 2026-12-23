import { z } from "zod";

import { jsonError } from "../../../../../../lib/http";
import {
  findModels,
  giveCode,
  haltModels,
  tourPortal,
} from "../../../../../../lib/library/portal/service";
import { withDrawer } from "../../../../../../lib/plans/api";
import { once } from "../../../../../../lib/plans/once";

interface Context {
  params: Promise<{ sitio: string }>;
}
const Body = z.union([
  z.strictObject({
    said: z.string().trim().min(3).max(200),
    allowed: z.boolean(),
    permission: z.string().max(500).nullish(),
    retry: z.boolean().default(false),
  }),
  z.strictObject({
    whole: z.literal(true),
    /** Partir de nuevo, sin borrar lo guardado. */
    fresh: z.boolean().default(false),
    allowed: z.boolean(),
    permission: z.string().max(300).nullish(),
    retry: z.boolean().default(false),
  }),
  z.strictObject({ run: z.uuid(), code: z.string().trim().min(4).max(12) }),
]);

/**
 * Entra con la cuenta y trae los 3D de lo que se pide (`said`), recorre el portal entero (`whole`), o entrega el código de verificación que
 * pidió el portal (`run` y `code`). Contesta al tiro; cómo va se pregunta en `traer`.
 */
export async function POST(request: Request, context: Context): Promise<Response> {
  return withDrawer(
    once(request, async ({ db, member }) => {
      const body = Body.safeParse(await request.json().catch(() => null));
      if (!body.success) return jsonError(400, "INVALID", "Diga qué equipo traigo.");
      const { sitio } = await context.params;
      const desk =
        "code" in body.data
          ? await giveCode(db, member, sitio, body.data)
          : "whole" in body.data
            ? await tourPortal(db, member, sitio, body.data)
            : await findModels(db, member, sitio, body.data);
      return Response.json({ desk }, { status: 202 });
    }),
  );
}

/** Detiene la visita. Lo que alcanzó a guardar queda. */
export async function DELETE(_request: Request, context: Context): Promise<Response> {
  return withDrawer(async ({ db, member }) =>
    Response.json({ desk: await haltModels(db, member, (await context.params).sitio) }),
  );
}
