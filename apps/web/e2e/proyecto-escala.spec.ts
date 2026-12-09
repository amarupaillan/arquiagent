import { expect, test, type Page } from "@playwright/test";

import { E2E_ADMIN_EMAIL, e2ePassword } from "./accounts";

const FIXTURES = {
  pdf: { file: "e2e/fixtures/plano.pdf", mime: "application/pdf", label: "PDF de fondo" },
  image: { file: "e2e/fixtures/fondo.png", mime: "image/png", label: "Imagen de fondo" },
} as const;

async function loginAsAdmin(page: Page) {
  await page.goto("/ingresar");
  await page.getByLabel("Correo").fill(E2E_ADMIN_EMAIL);
  await page.getByLabel("Contraseña").fill(e2ePassword("ADMIN"));
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/proyectos$/);
}

// Flujo de aceptación de W11: entrar, crear proyecto, subir fondo y calibrar la escala.
for (const kind of ["pdf", "image"] as const) {
  test(`crear proyecto con ${FIXTURES[kind].label}, subir fondo y calibrar escala`, async ({
    page,
  }) => {
    const fixture = FIXTURES[kind];
    const name = `Cocina e2e ${kind} ${Date.now()}`;

    await loginAsAdmin(page);
    await page.getByRole("link", { name: "Nuevo proyecto" }).click();
    await page.getByLabel("Nombre del proyecto").fill(name);
    await page.getByLabel("Cliente (opcional)").fill("Cliente de prueba");
    await page.getByLabel(fixture.label, { exact: false }).check();
    await page.getByRole("button", { name: "Crear proyecto" }).click();

    // 1. Subir el fondo.
    await expect(page).toHaveURL(/\/proyectos\/[0-9a-f-]{36}\/fondo$/);
    await page.getByLabel("Archivo de fondo").setInputFiles(fixture.file);
    await page.getByRole("button", { name: "Subir y continuar" }).click();

    // 2. Calibrar: el fondo aparece y se marcan dos puntos.
    await expect(page).toHaveURL(/\/proyectos\/[0-9a-f-]{36}\/calibrar$/);
    const area = page.getByTestId("area-calibracion");
    await expect(area).toBeVisible();
    if (kind === "pdf") {
      await expect
        .poll(() =>
          page.getByLabel("Fondo PDF").evaluate((node) => (node as HTMLCanvasElement).width),
        )
        .toBeGreaterThan(0);
    } else {
      await expect(page.getByAltText("Fondo del proyecto")).toBeVisible();
    }

    const box = await area.boundingBox();
    if (!box) throw new Error("El área de calibración no tiene tamaño.");
    await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.5);
    await page.mouse.click(box.x + box.width * 0.8, box.y + box.height * 0.5);
    await expect(page.getByTestId("estado-puntos")).toContainText("Puntos marcados: 2");

    // 3. Distancia real y guardado.
    await page.getByLabel("Distancia real entre los dos puntos (mm)").fill("3000");
    await expect(page.getByTestId("vista-previa-escala")).toContainText("mm");
    await page.getByRole("button", { name: "Guardar escala" }).click();

    // 4. Vuelve al proyecto con la escala guardada.
    await expect(page).toHaveURL(/\/proyectos\/[0-9a-f-]{36}$/);
    await expect(page.getByText("Escala calibrada")).toBeVisible();
    await expect(page.getByRole("heading", { name: name })).toBeVisible();

    // 5. Aparece en la lista de proyectos.
    await page.goto("/proyectos");
    await expect(page.getByRole("link", { name })).toBeVisible();
  });
}
