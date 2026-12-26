import { expect, test } from "@playwright/test";

import {
  E2E_ADMIN_EMAIL,
  E2E_ARCHITECT_EMAIL,
  E2E_OUTSIDER_EMAIL,
  E2E_VIEWER_EMAIL,
  e2ePassword,
} from "./accounts";
import { login } from "./helpers";

const RECOVERY_MESSAGE =
  "Si el correo está registrado, le enviamos un enlace para cambiar la contraseña.";

test("sin sesión, /proyectos lleva a ingresar", async ({ page }) => {
  await page.goto("/proyectos");
  await expect(page).toHaveURL(/\/ingresar\?next=%2Fproyectos/);
  await expect(page.getByRole("heading", { name: "Ingresar" })).toBeVisible();
});

test("contraseña incorrecta muestra un mensaje genérico", async ({ page }) => {
  await login(page, E2E_ADMIN_EMAIL, "contraseña-equivocada-123");
  // Next agrega su propio role="alert" (anunciador de rutas): se busca el aviso dentro del formulario.
  await expect(page.locator("form").getByRole("alert")).toHaveText(
    "Correo o contraseña incorrectos.",
  );
  await expect(page).toHaveURL(/\/ingresar/);
});

// El mismo texto exista o no la cuenta: la página no revela qué correos están registrados.
for (const [account, email] of [
  ["inexistente", "nadie-registrado@example.com"],
  ["existente", E2E_VIEWER_EMAIL],
] as const) {
  test(`recuperar contraseña responde igual con una cuenta ${account}`, async ({ page }) => {
    await page.goto("/recuperar");
    await page.getByLabel("Correo").fill(email);
    await page.getByRole("button", { name: "Enviar enlace" }).click();
    await expect(page.getByRole("status")).toHaveText(RECOVERY_MESSAGE);
  });
}

test("con sesión pero sin organización muestra Sin acceso y deja cerrar sesión", async ({
  page,
}) => {
  await login(page, E2E_OUTSIDER_EMAIL, e2ePassword("OUTSIDER"));
  await expect(page).toHaveURL(/\/sin-acceso$/);
  await expect(page.getByRole("heading", { name: "Sin acceso" })).toBeVisible();

  // Sin bucle entre /proyectos e /ingresar: ambas llevan a la misma página.
  await page.goto("/proyectos");
  await expect(page).toHaveURL(/\/sin-acceso$/);
  await page.goto("/ingresar");
  await expect(page).toHaveURL(/\/sin-acceso$/);

  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page).toHaveURL(/\/ingresar$/);
  await page.goto("/proyectos");
  await expect(page).toHaveURL(/\/ingresar\?next=%2Fproyectos/);
});

test("administrador entra a sus planos y ve proyectos y administración", async ({ page }) => {
  await login(page, E2E_ADMIN_EMAIL, e2ePassword("ADMIN"));
  await expect(page).toHaveURL(/\/inicio$/);
  await expect(page.getByRole("heading", { name: /^Buen/ })).toBeVisible();
  await page.goto("/proyectos");
  await expect(page.getByRole("heading", { name: "Planos (operador)" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Administración" })).toBeVisible();
  await page.goto("/admin/usuarios");
  await expect(page.getByRole("heading", { name: "Miembros" })).toBeVisible();
  // El correo sale en la columna Correo y, en la semilla E2E, también como nombre: se busca la fila.
  await expect(page.getByRole("row", { name: E2E_ADMIN_EMAIL })).toBeVisible();
});

test("solo lectura no ve crear plano, crear proyecto ni administración", async ({ page }) => {
  await login(page, E2E_VIEWER_EMAIL, e2ePassword("VIEWER"));
  await expect(page).toHaveURL(/\/inicio$/);
  await expect(page.getByRole("heading", { name: /^Buen/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Nuevo plano" })).toHaveCount(0);
  await page.goto("/planos/nuevo");
  await expect(page).toHaveURL(/\/planos$/);

  await page.goto("/proyectos");
  await expect(page.getByRole("heading", { name: "Planos (operador)" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Nuevo plano" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Administración" })).toHaveCount(0);

  await page.goto("/admin/usuarios");
  await expect(page).toHaveURL(/\/proyectos$/);
});

test("arquitecto ve el formulario de fondo (D34)", async ({ page }) => {
  await login(page, E2E_ARCHITECT_EMAIL, e2ePassword("ARCHITECT"));
  await expect(page).toHaveURL(/\/inicio$/);
  await page.goto("/proyectos/00000000-0000-4000-8000-000000000101/fondo");
  await expect(page).toHaveURL(/\/proyectos\/00000000-0000-4000-8000-000000000101\/fondo$/);
  await expect(page.getByLabel("Archivo de fondo")).toHaveCount(1);
});
