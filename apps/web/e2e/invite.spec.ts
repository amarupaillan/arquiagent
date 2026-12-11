import { randomBytes } from "node:crypto";

import { expect, test } from "@playwright/test";

import { SEED_ORG_ID } from "./accounts";
import { anonClient, serviceClient } from "./helpers";

// Invitación (W11): el correo lleva a /auth/callback con token_hash y type=invite
// (supabase/templates/invite.html). Aquí el enlace sale de generateLink, sin enviar correo.
test("invitación: el enlace abre Nueva contraseña, la guarda y entra a proyectos", async ({
  page,
}) => {
  const admin = serviceClient();
  const email = `e2e-invite-${Date.now()}@example.com`;
  const { data, error } = await admin.auth.admin.generateLink({ type: "invite", email });
  expect(error).toBeNull();
  const userId = data.user?.id;
  const tokenHash = data.properties?.hashed_token;
  if (!userId || !tokenHash) throw new Error("generateLink no devolvió usuario ni token.");

  try {
    // El administrador crea la membresía al invitar (inviteMember); aquí se hace con service_role.
    const membership = await admin
      .from("membership")
      .insert({ org_id: SEED_ORG_ID, user_id: userId, role: "viewer", display_name: email });
    expect(membership.error).toBeNull();

    await page.goto(
      `/auth/callback?token_hash=${encodeURIComponent(tokenHash)}&type=invite&next=/restablecer`,
    );
    await expect(page).toHaveURL(/\/restablecer$/);
    await expect(page.getByRole("heading", { name: "Nueva contraseña" })).toBeVisible();

    const password = `e2e-${randomBytes(12).toString("hex")}`;
    await page.getByLabel("Nueva contraseña").fill(password);
    await page.getByLabel("Repita la contraseña").fill(password);
    await page.getByRole("button", { name: "Guardar contraseña" }).click();
    await expect(page).toHaveURL(/\/proyectos$/);
    await expect(page.getByRole("heading", { name: "Proyectos" })).toBeVisible();

    // La contraseña nueva sirve para ingresar.
    const { error: signInError } = await anonClient().auth.signInWithPassword({ email, password });
    expect(signInError).toBeNull();
  } finally {
    await admin.auth.admin.deleteUser(userId);
  }
});

test("un enlace inválido vuelve a ingresar con un aviso claro", async ({ page }) => {
  await page.goto("/auth/callback?token_hash=no-valido&type=invite&next=/restablecer");
  await expect(page).toHaveURL(/\/ingresar\?error=enlace$/);
  await expect(page.getByTestId("login-notice")).toContainText(
    "El enlace no es válido o ya venció.",
  );
  await expect(page.getByLabel("Correo")).toBeVisible();
});
