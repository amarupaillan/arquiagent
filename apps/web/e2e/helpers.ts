import type { Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

function localSupabaseUrl(): string {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) throw new Error("E2E: falta NEXT_PUBLIC_SUPABASE_URL.");
  const host = new URL(url).hostname;
  if (host !== "127.0.0.1" && host !== "localhost") {
    throw new Error("E2E: solo corre contra una base local de Supabase CLI.");
  }
  return url;
}

/** Cliente anónimo, como el del navegador: la RLS decide. */
export function anonClient(): SupabaseClient {
  return createClient(localSupabaseUrl(), process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Cliente de servicio solo para preparar datos en la base local (nunca en el navegador). */
export function serviceClient(): SupabaseClient {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("E2E: falta SUPABASE_SERVICE_ROLE_KEY.");
  return createClient(localSupabaseUrl(), key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Ingresa con correo y contraseña desde /ingresar (no espera ningún destino). */
export async function login(page: Page, email: string, password: string) {
  await page.goto("/ingresar");
  await page.getByLabel("Correo").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
}
