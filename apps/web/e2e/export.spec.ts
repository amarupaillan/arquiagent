import { expect, test } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  E2E_ADMIN_EMAIL,
  E2E_VIEWER_EMAIL,
  e2ePassword,
  SEED_ORG_ID,
  SEED_PROJECT_ID,
} from "./accounts";
import { login, serviceClient } from "./helpers";

// Exportar (W15) con la sesión de W11 en cookies: la acción de servidor usa el JWT del usuario
// y la RLS de job decide. Cada prueba crea su propia revisión (la idempotencia es por revisión).
async function createRevision(admin: SupabaseClient): Promise<string> {
  const { data: last, error: readError } = await admin
    .from("revision")
    .select("seq")
    .eq("project_id", SEED_PROJECT_ID)
    .eq("kind", "plan")
    .order("seq", { ascending: false })
    .limit(1);
  if (readError) throw readError;
  const seq = ((last?.[0]?.seq as number | undefined) ?? 0) + 1;
  const { data, error } = await admin
    .from("revision")
    .insert({
      org_id: SEED_ORG_ID,
      project_id: SEED_PROJECT_ID,
      kind: "plan",
      seq,
      doc: { entities: [] },
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id as string;
}

async function exportJobs(admin: SupabaseClient, revisionId: string) {
  const { data, error } = await admin
    .from("job")
    .select("id, type, status, payload")
    .eq("idem_key", `cad.export:${revisionId}:dxf`);
  if (error) throw error;
  return data ?? [];
}

test("exportar DXF encola el trabajo con la sesión de la app", async ({ page }) => {
  const admin = serviceClient();
  const revisionId = await createRevision(admin);

  await login(page, E2E_ADMIN_EMAIL, e2ePassword("ADMIN"));
  await expect(page).toHaveURL(/\/proyectos$/);
  await page.goto(`/proyectos/${SEED_PROJECT_ID}/revisiones/${revisionId}`);
  await page.getByRole("button", { name: "Exportar DXF" }).click();
  await expect(page.getByRole("status")).toContainText("Exportación en cola (DXF)");

  const jobs = await exportJobs(admin, revisionId);
  expect(jobs).toHaveLength(1);
  expect(jobs[0]).toMatchObject({
    type: "cad.export",
    status: "queued",
    payload: { revision_id: revisionId, format: "dxf" },
  });
  // Sin worker en E2E: se borra el trabajo para no dejarlo en cola.
  await admin.from("job").delete().eq("id", jobs[0]!.id);
});

test("un lector no puede exportar: la base rechaza su sesión", async ({ page }) => {
  const admin = serviceClient();
  const revisionId = await createRevision(admin);

  await login(page, E2E_VIEWER_EMAIL, e2ePassword("VIEWER"));
  await expect(page).toHaveURL(/\/proyectos$/);
  await page.goto(`/proyectos/${SEED_PROJECT_ID}/revisiones/${revisionId}`);
  await page.getByRole("button", { name: "Exportar DXF" }).click();
  // Next agrega su propio role="alert" (anunciador de rutas): se busca dentro de la sección.
  await expect(page.getByRole("region", { name: "Exportar plano" }).getByRole("alert")).toHaveText(
    "solo operadores pueden exportar",
  );
  expect(await exportJobs(admin, revisionId)).toHaveLength(0);
});
