import { randomBytes } from "node:crypto";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import {
  E2E_ADMIN_EMAIL,
  E2E_ARCHITECT_EMAIL,
  E2E_OUTSIDER_EMAIL,
  E2E_VIEWER_EMAIL,
  SEED_ORG_ID,
} from "./accounts";

type Role = "admin" | "viewer" | "architect";

function isLocalUrl(url: string): boolean {
  const host = new URL(url).hostname;
  return host === "127.0.0.1" || host === "localhost";
}

async function ensureUser(admin: SupabaseClient, email: string, password: string): Promise<string> {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (data?.user) return data.user.id;

  // Ya existe de una corrida anterior: cambiar su contraseña a la de esta corrida.
  const { data: list, error: listError } = await admin.auth.admin.listUsers({
    page: 1,
    perPage: 1000,
  });
  const existing = list?.users.find((user) => user.email === email);
  if (!existing)
    throw new Error(`No se pudo crear ${email}: ${error?.message ?? listError?.message}`);
  await admin.auth.admin.updateUserById(existing.id, { password, email_confirm: true });
  return existing.id;
}

export default async function globalSetup() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error(
      "E2E: faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY (en CI los entrega el job e2e).",
    );
  }
  if (!isLocalUrl(url)) {
    throw new Error(
      "E2E: solo corre contra una base local de Supabase CLI, nunca contra un proyecto remoto.",
    );
  }

  const admin = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const passwords = {
    ADMIN: `e2e-${randomBytes(12).toString("hex")}`,
    VIEWER: `e2e-${randomBytes(12).toString("hex")}`,
    ARCHITECT: `e2e-${randomBytes(12).toString("hex")}`,
    OUTSIDER: `e2e-${randomBytes(12).toString("hex")}`,
  } as const;
  process.env.E2E_ADMIN_PASSWORD = passwords.ADMIN;
  process.env.E2E_VIEWER_PASSWORD = passwords.VIEWER;
  process.env.E2E_ARCHITECT_PASSWORD = passwords.ARCHITECT;
  process.env.E2E_OUTSIDER_PASSWORD = passwords.OUTSIDER;

  const members: Array<{ email: string; password: string; role: Role }> = [
    { email: E2E_ADMIN_EMAIL, password: passwords.ADMIN, role: "admin" },
    { email: E2E_VIEWER_EMAIL, password: passwords.VIEWER, role: "viewer" },
    { email: E2E_ARCHITECT_EMAIL, password: passwords.ARCHITECT, role: "architect" },
  ];
  for (const member of members) {
    const userId = await ensureUser(admin, member.email, member.password);
    const { error } = await admin
      .from("membership")
      .upsert(
        { org_id: SEED_ORG_ID, user_id: userId, role: member.role, display_name: member.email },
        { onConflict: "org_id,user_id" },
      );
    if (error)
      throw new Error(`No se pudo crear la membresía de ${member.email}: ${error.message}`);
  }

  // Usuario sin membresía: debe quedar fuera de todo.
  await ensureUser(admin, E2E_OUTSIDER_EMAIL, passwords.OUTSIDER);
}
