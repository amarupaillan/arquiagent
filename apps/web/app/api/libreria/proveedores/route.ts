import { z } from "zod";

import { getAccess } from "../../../../lib/auth/session";
import { jsonError } from "../../../../lib/http";
import { outside } from "../../../../lib/library/outside";
import {
  addSupplier,
  listSuppliers,
  NAME_MAX,
  suggestedFor,
  whichSupplier,
} from "../../../../lib/library/supplier-store";
import { siteIn } from "../../../../lib/library/suppliers";
import { explain, withDrawer } from "../../../../lib/plans/api";
import { once } from "../../../../lib/plans/once";
import { createServerSupabase } from "../../../../lib/supabase/server";

/** Empresas donde se busca, y las principales que falta agregar. */
export async function GET(): Promise<Response> {
  const { member } = await getAccess();
  if (!member) return jsonError(401, "NO_SESSION", "Su sesión venció. Vuelva a ingresar.");
  try {
    const suppliers = await listSuppliers(await createServerSupabase(), member);
    return Response.json({ suppliers, suggested: suggestedFor(suppliers) });
  } catch (error) {
    const { status, code, message } = explain(error);
    return jsonError(status, code, message);
  }
}

const Body = z
  .strictObject({
    name: z.string().trim().min(1).max(NAME_MAX).optional(),
    site: z.string().trim().min(1).max(300).optional(),
  })
  .refine(({ name, site }) => name !== undefined || site !== undefined);

/** Agrega una empresa por su nombre, su dirección o las dos. Sin dirección puede haber que elegirla. */
export async function POST(request: Request): Promise<Response> {
  return withDrawer(
    once(request, async ({ db, member }) => {
      const body = Body.safeParse(await request.json().catch(() => null));
      if (!body.success) return jsonError(400, "INVALID", "Escriba el nombre de la empresa.");
      const { name, site } = body.data;
      if (site !== undefined && siteIn(site) === null) {
        return jsonError(400, "INVALID", "Esa dirección no sirve. Escriba, por ejemplo, unox.com.");
      }
      const found = await whichSupplier(site ?? name ?? "", outside(member).web);
      if (!("site" in found)) return Response.json({ added: null, unsure: found });
      const added = await addSupplier(db, member, name && site ? { ...found, name } : found);
      return Response.json({ added, unsure: null });
    }),
  );
}
