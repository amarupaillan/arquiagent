import { z } from "zod";

import { jsonError } from "../../../../../lib/http";
import { withDrawer } from "../../../../../lib/plans/api";
import { once } from "../../../../../lib/plans/once";
import { answerCode, runOf, startRun } from "../../../../../lib/portal/runs";

interface Context {
  params: Promise<{ sitio: string }>;
}

/** Cómo va la última visita a ese portal. */
export async function GET(_request: Request, context: Context): Promise<Response> {
  return withDrawer(async ({ member }) =>
    Response.json({ run: runOf(member, (await context.params).sitio) }),
  );
}

const Body = z.union([
  z.strictObject({ said: z.string().trim().min(3).max(200) }),
  z.strictObject({ run: z.uuid(), code: z.string().trim().min(4).max(12) }),
]);

/** Trae los 3D de lo que se pide (`said`), o entrega el código que pidió el portal (`run` y `code`). */
export async function POST(request: Request, context: Context): Promise<Response> {
  return withDrawer(
    once(request, async ({ db, member }) => {
      const body = Body.safeParse(await request.json().catch(() => null));
      if (!body.success) return jsonError(400, "INVALID", "Diga qué equipo traigo del portal.");
      const { sitio } = await context.params;
      const run =
        "code" in body.data
          ? answerCode(member, sitio, body.data.run, body.data.code)
          : startRun(db, member, sitio, body.data.said);
      return Response.json({ run }, { status: 202 });
    }),
  );
}
