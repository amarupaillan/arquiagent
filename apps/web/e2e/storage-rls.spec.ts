import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

import {
  E2E_OUTSIDER_EMAIL,
  E2E_VIEWER_EMAIL,
  e2ePassword,
  SEED_ORG_ID,
  SEED_PROJECT_ID,
} from "./accounts";

// Pruebas defensivas de RLS y Storage con cuentas de prueba: el lector no escribe,
// y quien no es miembro no lee nada. Sin browser.

function anonClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );
}

async function signedIn(email: string, password: string) {
  const client = anonClient();
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return client;
}

test("un lector no puede subir fondos a Storage", async () => {
  const viewer = await signedIn(E2E_VIEWER_EMAIL, e2ePassword("VIEWER"));
  const path = `${SEED_ORG_ID}/${SEED_PROJECT_ID}/intento-lector-${Date.now()}.png`;
  const { error } = await viewer.storage
    .from("sources")
    .upload(path, new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }), {
      contentType: "image/png",
    });
  expect(error).not.toBeNull();
});

test("un lector no puede cambiar la escala de un proyecto", async () => {
  const viewer = await signedIn(E2E_VIEWER_EMAIL, e2ePassword("VIEWER"));
  const { data, error } = await viewer
    .from("project")
    .update({ settings: { calibracion: { mmPerUnit: 1 } } })
    .eq("id", SEED_PROJECT_ID)
    .select("id");
  // RLS filtra la fila: no hay filas actualizadas (puede venir o no un error).
  expect(data ?? []).toHaveLength(0);
  expect(error === null || typeof error.message === "string").toBe(true);
});

test("quien no es miembro no ve proyectos ni archivos de la organización", async () => {
  const outsider = await signedIn(E2E_OUTSIDER_EMAIL, e2ePassword("OUTSIDER"));
  const { data: projects } = await outsider.from("project").select("id").eq("org_id", SEED_ORG_ID);
  expect(projects ?? []).toHaveLength(0);

  const { data: files } = await outsider.storage.from("sources").list(SEED_ORG_ID);
  expect(files ?? []).toHaveLength(0);
});
