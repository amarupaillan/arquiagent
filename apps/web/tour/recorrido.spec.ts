import { join } from "node:path";

import { expect, type Page, test } from "@playwright/test";

/** Planos de ejemplo de la demostración (lib/demo/seed.ts). */
const plan = (n: number): string => `/planos/de300000-0000-4000-8000-00000000010${n}`;
const quoteOf = (path: string): string => path.replace("/planos/", "/entregas/");

const say = async (page: Page, words: string): Promise<void> => {
  await page.getByLabel("Qué quiere cambiar").fill(words);
  await page.getByRole("button", { name: "Enviar" }).click();
};
const accept = (page: Page) => page.getByRole("button", { name: "Está bien" });
/** Acepta y espera a que quede guardado: la pantalla ya dice "Borrador" un momento antes. */
const save = async (page: Page): Promise<void> => {
  const saved = page.waitForResponse((response) => response.url().endsWith("/decidir"));
  await accept(page).click();
  expect((await saved).ok()).toBe(true);
};
const head = (page: Page) => page.getByRole("main");

/** Baja un archivo con la sesión de la página y revisa que sea lo que dice ser. */
const isFile = async (page: Page, href: string | null, start: string): Promise<void> => {
  const answer = await page.request.get(href ?? "", { timeout: 60_000 });
  expect(answer.status(), href ?? "sin enlace").toBe(200);
  const bytes = await answer.body();
  expect(bytes.subarray(0, start.length).toString("latin1")).toBe(start);
  expect(bytes.byteLength).toBeGreaterThan(1000);
};

// Un error de la página hace fallar el tramo aunque lo de encima se vea bien.
const broken = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const errors: string[] = [];
  broken.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", (response) => {
    if (response.status() >= 500) errors.push(`${response.status()} ${response.url()}`);
  });
});
test.afterEach(({ page }) => expect(broken.get(page)).toEqual([]));

for (const kind of ["pdf", "dxf"]) {
  test(`0. de un plano de CAD en ${kind.toUpperCase()} a la cotización`, async ({ page }) => {
    await page.goto("/planos/nuevo", { waitUntil: "networkidle" });
    await page
      .locator("input[type=file]")
      .first()
      .setInputFiles(join(__dirname, `files/cocina_l.${kind}`));
    // El plano de muestra mide 8,20 × 7,20 m y trae 9 equipos.
    await expect(head(page)).toContainText(/Mide en total\s*8,(?:198|20)0? × 7,20[01]? m/);
    await expect(head(page)).toContainText("6 muros, 2 puertas, 2 ventanas, 9 equipos");
    await page.getByLabel(/Nombre del plano/).fill(`PRUEBA Importado ${kind}`);
    await page.getByRole("button", { name: "Crear el plano" }).click();
    await page.waitForURL(/\/planos\/[0-9a-f-]{36}$/);
    await expect(head(page)).toContainText("Propuesta");
    await save(page);
    await expect(head(page)).toContainText("Borrador");

    await page.getByRole("button", { name: "Maqueta", exact: true }).click();
    await expect(page.getByRole("img", { name: "Maqueta 3D del plano" })).toBeVisible();

    const path = new URL(page.url()).pathname;
    await page.goto(quoteOf(path), { waitUntil: "networkidle" });
    for (const name of ["Freidora", "Plancha", "Congelador"]) {
      await expect(head(page)).toContainText(name);
    }
    const price = page.getByRole("textbox", { name: /precio/i }).first();
    await price.fill("100000");
    await price.press("Tab");
    await expect(page.getByRole("region", { name: "Total" })).toContainText("19.000");
  });
}

test("1. de la foto del croquis a la cotización", async ({ page }) => {
  await page.goto("/planos/nuevo", { waitUntil: "networkidle" });
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles(join(__dirname, "../e2e/fixtures/background.png"));
  await page.getByLabel("Cuénteme qué es").fill("Es la cocina de un restorán");
  await page.getByLabel(/Nombre del plano/).fill("PRUEBA Recorrido");
  await page.getByRole("button", { name: "Pasar a plano" }).click();
  await page.waitForURL(/\/planos\/[0-9a-f-]{36}$/);

  // La propuesta no es el plano hasta que se acepta.
  await expect(head(page)).toContainText("Propuesta");
  await save(page);
  await expect(head(page)).toContainText("Borrador");

  await say(page, "corre la puerta 50 cm");
  // La pregunta también sale en el Asistente: se contesta sobre el plano.
  await page
    .getByRole("region", { name: "Plano" })
    .getByRole("button", { name: /50 cm a la derecha/ })
    .click();
  await expect(head(page)).toContainText("Propuesta");
  await save(page);
  await expect(head(page)).toContainText(/Versión 3.*Borrador/);

  // Queda igual al volver a entrar, y la cotización sale de esa versión.
  const path = new URL(page.url()).pathname;
  await page.reload();
  await expect(head(page)).toContainText(/Versión 3.*Borrador/);
  await page.goto(quoteOf(path));
  await expect(head(page)).toContainText("versión 3, la última");
  await expect(page.getByRole("region", { name: "Total" })).toBeVisible();
});

test("2. no era eso, y deshacer", async ({ page }) => {
  await page.goto(plan(1), { waitUntil: "networkidle" });
  await say(page, "corre la puerta 50 cm a la derecha");
  await expect(head(page)).toContainText("Propuesta");
  await page.getByRole("button", { name: "No era eso" }).click();
  await expect(head(page)).toContainText(/Versión 2.*Borrador/);
  await say(page, "corre la puerta 20 cm a la derecha");
  await save(page);
  await expect(head(page)).toContainText(/Versión 3.*Borrador/);
  await page.getByRole("button", { name: "Deshacer" }).click();
  await expect(head(page)).not.toContainText("Versión 3");
});

test("3. un equipo de la librería llega al plano", async ({ page }) => {
  await page.goto(plan(2), { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Equipos de la librería" }).click();
  await page.getByRole("button", { name: /^Basurero/ }).click();
  const box = await page.getByRole("group", { name: "Plano", exact: true }).boundingBox();
  if (!box) throw new Error("No está el plano");
  await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.6);
  await expect(page.getByRole("button", { name: /^Basurero, / })).toBeVisible();
  await save(page);
  await page.goto(quoteOf(plan(2)));
  await expect(head(page)).toContainText("Basurero");
});

test("4. la maqueta se dibuja, y se pide el render", async ({ page }) => {
  await page.goto(plan(5), { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Maqueta", exact: true }).click();
  await expect(page.getByRole("img", { name: "Maqueta 3D del plano" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Mostrar techo" })).toBeEnabled();
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.getByRole("button", { name: "Ver entera" }).click();
  await page.getByRole("button", { name: "Render", exact: true }).click();
  await expect(page.getByRole("button", { name: "Render", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("5. PDF, DXF y láminas", async ({ page }) => {
  await page.goto("/entregas");
  const card = page.getByRole("article").filter({ hasText: "PRUEBA Casino con isla" });
  await isFile(
    page,
    await card.getByRole("link", { name: /PDF/ }).first().getAttribute("href"),
    "%PDF",
  );
  await isFile(
    page,
    await card.getByRole("link", { name: /DXF/ }).first().getAttribute("href"),
    "  0",
  );

  await page.goto(`${plan(5)}/laminas`);
  for (const kind of ["Elevaciones", "Cortes"]) {
    await page.getByRole("button", { name: kind }).click();
    if (kind === "Cortes") await page.getByRole("button", { name: "A lo ancho" }).click();
    await expect(page.getByRole("img", { name: /escala 1:/ })).toBeVisible();
    await isFile(
      page,
      await page.getByRole("link", { name: "Abrir PDF" }).getAttribute("href"),
      "%PDF",
    );
  }
  await page.getByRole("button", { name: "Fabricación" }).click();
  await expect(page.getByRole("region", { name: "Lámina" })).toBeVisible();
});

test("6. comparar dos versiones", async ({ page }) => {
  await page.goto(`${plan(4)}/comparar`);
  await expect(page.getByRole("status").first()).toContainText("7 cambios");
  await expect(page.getByRole("figure", { name: "Versión 3" }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Se agregó el mesón de trabajo/ })).toBeVisible();
});

test("7. poner un precio cambia el total, el PDF y el Excel", async ({ page }) => {
  await page.goto(quoteOf(plan(4)), { waitUntil: "networkidle" });
  const total = page.getByRole("region", { name: "Total" });
  const price = page.getByRole("textbox", { name: /precio/i }).first();
  await price.fill("100000");
  await price.press("Tab");
  await expect(total).toContainText("19.000");
  await isFile(
    page,
    await page.getByRole("link", { name: "Abrir la cotización en PDF" }).getAttribute("href"),
    "%PDF",
  );
  await isFile(
    page,
    await page.getByRole("link", { name: "Descargar la cotización en Excel" }).getAttribute("href"),
    "PK",
  );
});

test("8. contestar lo que pregunta y revisar los avisos", async ({ page }) => {
  await page.goto(plan(3), { waitUntil: "networkidle" });
  await page.getByRole("group", { name: "Pregunta" }).getByRole("button").first().click();
  await expect(head(page)).toContainText(/Versión \d/);
  await page.goto(plan(5), { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /^Revíselo/ }).click();
  await expect(head(page)).toContainText(/aviso/i);
});

for (const [name, path] of [
  ["Inicio", "/inicio"],
  ["Mis planos", "/planos"],
  ["Levantamientos", "/levantamientos"],
  ["Librería", "/libreria"],
  ["Buscador", "/libreria/buscar"],
  ["Renders", "/renders"],
  ["Papelera", "/papelera"],
  ["Lo que aprendí", "/aprendido"],
] as const) {
  test(`9. ${name} abre y no se sale de la pantalla`, async ({ page }) => {
    for (const size of [
      { width: 1180, height: 820 },
      { width: 820, height: 1180 },
    ]) {
      await page.setViewportSize(size);
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const wide = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(wide).toBeLessThanOrEqual(size.width);
    }
  });
}
