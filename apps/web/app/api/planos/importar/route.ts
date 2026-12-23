import { proposedFrom, proposeImport } from "../../../../lib/imports/create";
import { formOf, planNameFrom, readImportForm } from "../../../../lib/imports/form";
import { readCadFile } from "../../../../lib/imports/read-file";
import { keepAlive } from "../../../../lib/imports/slow";
import { explain, withDrawer } from "../../../../lib/plans/api";
import { once } from "../../../../lib/plans/once";
import { createPlan } from "../../../../lib/plans/store";

/**
 * Crea un plano desde un PDF o DXF de CAD. Vuelve a leer el archivo con el mismo pedido: del navegador
 * solo llegan las correcciones de la persona, nunca operaciones. Lo leído queda como propuesta.
 */
export function POST(request: Request): Promise<Response> {
  return keepAlive(
    withDrawer(
      once(request, async ({ db, member }) => {
        const form = await readImportForm(await formOf(request));
        // Aquí no se corta si la persona se va: ya tocó "Crear el plano".
        const reading = await readCadFile(form.bytes, form.kind, form.request);
        const proposed = proposedFrom(reading, form.changes);
        const id =
          form.plan ?? (await createPlan(db, member, form.name || planNameFrom(form.fileName)));
        try {
          await proposeImport(db, member, id, { form, reading, proposed });
        } catch (error) {
          // El plano ya existe: con su id, el próximo intento sigue en ese y no deja otro vacío.
          const { status, code, message } = explain(error);
          return Response.json({ id, error: { code, message } }, { status });
        }
        return Response.json({ id }, { status: 201 });
      }),
    ),
  );
}
