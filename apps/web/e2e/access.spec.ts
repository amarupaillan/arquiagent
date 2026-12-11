import { expect, test } from "@playwright/test";

import { E2E_ADMIN_EMAIL, E2E_ARCHITECT_EMAIL, E2E_VIEWER_EMAIL, e2ePassword } from "./accounts";

async function login(page: import("@playwright/test").Page, email: string, password: string) {
  await page.goto("/ingresar");
  await page.getByLabel("Correo").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
}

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

test("recuperar contraseña responde igual exista o no la cuenta", async ({ page }) => {
  await page.goto("/recuperar");
  await page.getByLabel("Correo").fill("nadie-registrado@example.com");
  await page.getByRole("button", { name: "Enviar enlace" }).click();
  await expect(page.getByRole("status")).toContainText("Si el correo está registrado");
});

test("administrador entra, ve proyectos y administración", async ({ page }) => {
  await login(page, E2E_ADMIN_EMAIL, e2ePassword("ADMIN"));
  await expect(page).toHaveURL(/\/proyectos$/);
  await expect(page.getByRole("heading", { name: "Proyectos" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Administración" })).toBeVisible();
  await page.goto("/admin/usuarios");
  await expect(page.getByRole("heading", { name: "Miembros" })).toBeVisible();
  // El correo sale en la columna Correo y, en la semilla E2E, también como nombre: se busca la fila.
  await expect(page.getByRole("row", { name: E2E_ADMIN_EMAIL })).toBeVisible();
});

test("solo lectura no ve crear proyecto ni administración", async ({ page }) => {
  await login(page, E2E_VIEWER_EMAIL, e2ePassword("VIEWER"));
  await expect(page).toHaveURL(/\/proyectos$/);
  await expect(page.getByRole("link", { name: "Nuevo proyecto" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Administración" })).toHaveCount(0);

  await page.goto("/admin/usuarios");
  await expect(page).toHaveURL(/\/proyectos$/);
});

test("arquitecto ve el formulario de fondo (D34)", async ({ page }) => {
  await login(page, E2E_ARCHITECT_EMAIL, e2ePassword("ARCHITECT"));
  await expect(page).toHaveURL(/\/proyectos$/);
  await page.goto("/proyectos/00000000-0000-4000-8000-000000000101/fondo");
  await expect(page).toHaveURL(/\/proyectos\/00000000-0000-4000-8000-000000000101\/fondo$/);
  await expect(page.getByLabel("Archivo de fondo")).toHaveCount(1);
});
