import { expect, test } from "@playwright/test";

import { E2E_ARCHITECT_EMAIL, E2E_VIEWER_EMAIL, e2ePassword } from "./accounts";
import { login, serviceClient } from "./helpers";

// Lo central de la app (D50): foto del croquis → plano propuesto → corrección en palabras → aceptar
// o deshacer. La IA es de mentira (e2e/bin/claude); la base, los permisos y las fotos son de verdad.

async function doorOffsets(planId: string): Promise<(number | undefined)[]> {
  const { data, error } = await serviceClient()
    .from("revision")
    .select("seq, doc")
    .eq("project_id", planId)
    .order("seq");
  if (error) throw error;
  return data.map((row) => row.doc.openings?.p1?.offset as number | undefined);
}

test("el arquitecto pasa un croquis a plano, lo corrige y deshace", async ({ page }) => {
  const name = `Cocina e2e ${Date.now()}`;
  await login(page, E2E_ARCHITECT_EMAIL, e2ePassword("ARCHITECT"));
  await expect(page).toHaveURL(/\/inicio$/);

  // 1. La foto y lo que es.
  await page.getByRole("link", { name: "Nuevo plano" }).click();
  // La foto demora en prepararse: el botón espera, para que el croquis nunca viaje sin ella. Un PDF de
  // CAD tiene su propia pantalla (components/plan/import/).
  await page.getByLabel("Foto del croquis").setInputFiles("e2e/fixtures/background.png");
  await page.getByLabel("Cuénteme qué es").fill("es la cocina, las medidas son por dentro");
  await page.getByLabel("Nombre del plano").fill(name);
  await page.getByRole("button", { name: "Pasar a plano" }).click();

  // 2. La propuesta, con sus medidas comprobadas.
  await expect(page).toHaveURL(/\/planos\/[0-9a-f-]{36}$/);
  const planId = page.url().split("/").at(-1)!;
  const talk = page.getByRole("region", { name: "Asistente" });
  await expect(talk.getByText("Es una pieza de 5,20 por 3,80")).toBeVisible();
  await expect(talk.getByText("Las 2 medidas calzan con el plano")).toBeVisible();
  await expect(talk.getByText("Puse los muros de 15 cm.")).toBeVisible();
  await expect(page.getByRole("img", { name: `Plano ${name}` })).toBeVisible();
  await expect(page.getByAltText("Foto del croquis", { exact: true })).toBeVisible();
  expect(await doorOffsets(planId)).toEqual([undefined]);

  // 3. Una corrección ambigua se pregunta; se responde con un botón.
  await page.getByLabel("Qué quiere cambiar").fill("corre la puerta");
  await page.getByRole("button", { name: "Enviar" }).click();
  await expect(talk.getByText("¿Hacia qué lado la corro?")).toBeVisible();
  // Seguir hablando da por buena la propuesta anterior.
  expect(await doorOffsets(planId)).toEqual([undefined, 675]);
  await talk.getByRole("button", { name: "A la derecha" }).click();
  await expect(talk.getByText("Corrí la puerta 50 cm a la derecha.")).toBeVisible();
  expect(await doorOffsets(planId)).toEqual([undefined, 675]);

  // 4. Aceptar crea otra versión y deshacer vuelve a la anterior, sin borrar ninguna.
  await page.getByRole("button", { name: "Está bien" }).click();
  // El botón queda siempre en su lugar; sin nada que aceptar, apagado.
  await expect(page.getByRole("button", { name: "Está bien" })).toBeDisabled();
  await expect.poll(() => doorOffsets(planId)).toEqual([undefined, 675, 1175]);
  await page.getByRole("button", { name: "Deshacer" }).click();
  await expect(talk.getByText("Lo deshizo. El plano quedó como antes.")).toBeVisible();
  expect(await doorOffsets(planId)).toEqual([undefined, 675, 1175, 675]);

  // 5. Queda en la lista.
  await page.getByRole("link", { name: "Mis planos" }).click();
  await expect(page.getByRole("main").getByRole("link", { name })).toBeVisible();
});

test("si la IA falla, la foto y lo escrito quedan y se puede reintentar", async ({ page }) => {
  const said = `es la cocina, falla una vez ${Date.now()}`;
  await login(page, E2E_ARCHITECT_EMAIL, e2ePassword("ARCHITECT"));
  await expect(page).toHaveURL(/\/inicio$/);
  await page.goto("/planos/nuevo");
  await page.getByLabel("Foto del croquis").setInputFiles("e2e/fixtures/background.png");
  await page.getByLabel("Cuénteme qué es").fill(said);
  await page.getByRole("button", { name: "Pasar a plano" }).click();

  const talk = page.getByRole("region", { name: "Asistente" });
  await expect(talk.getByText("No pude conectarme con la IA.")).toBeVisible();
  await expect(talk.getByText(said)).toBeVisible();
  await expect(talk.getByAltText("Foto del croquis que mandó")).toBeVisible();
  await talk.getByRole("button", { name: "Volver a intentar" }).click();
  await expect(talk.getByText("Es una pieza de 5,20 por 3,80")).toBeVisible();
});

test("escribir de nuevo lo que falló no deja la pantalla pensando", async ({ page }) => {
  const said = `corre la puerta, falla una vez ${Date.now()}`;
  await login(page, E2E_ARCHITECT_EMAIL, e2ePassword("ARCHITECT"));
  await expect(page).toHaveURL(/\/inicio$/);
  await page.goto("/planos/nuevo");
  await page.getByLabel("Foto del croquis").setInputFiles("e2e/fixtures/background.png");
  await page.getByRole("button", { name: "Pasar a plano" }).click();
  const talk = page.getByRole("region", { name: "Asistente" });
  await expect(talk.getByText("Es una pieza de 5,20 por 3,80")).toBeVisible();

  // La segunda vez también falla: para la IA es otra pregunta, porque ya sabe que no respondió.
  const box = page.getByLabel("Qué quiere cambiar");
  for (let time = 0; time < 2; time += 1) {
    await box.fill(said);
    await page.getByRole("button", { name: "Enviar" }).click();
    await expect(box).toHaveValue("");
    await expect(talk.getByText("No pude conectarme con la IA.")).toBeVisible();
  }
  await expect(talk.getByText(said)).toHaveCount(1);
  await talk.getByRole("button", { name: "Volver a intentar" }).click();
  await expect(talk.getByText("¿Hacia qué lado la corro?")).toBeVisible();
});

test("una pantalla que quedó atrás no acepta algo que nadie vio en ella", async ({ page }) => {
  await login(page, E2E_ARCHITECT_EMAIL, e2ePassword("ARCHITECT"));
  await expect(page).toHaveURL(/\/inicio$/);
  await page.goto("/planos/nuevo");
  await page.getByLabel("Foto del croquis").setInputFiles("e2e/fixtures/background.png");
  await page.getByRole("button", { name: "Pasar a plano" }).click();
  const talk = page.getByRole("region", { name: "Asistente" });
  await expect(talk.getByText("Es una pieza de 5,20 por 3,80")).toBeVisible();
  const planId = page.url().split("/").at(-1)!;

  // La otra pantalla ve la misma propuesta y no se entera de lo que sigue.
  const other = await page.context().newPage();
  await other.route("**/estado", (route) => route.abort());
  await other.goto(`/planos/${planId}`);
  await expect(other.getByRole("button", { name: "Está bien" })).toBeEnabled();

  await page.getByLabel("Qué quiere cambiar").fill("corre la puerta 50 cm a la derecha");
  await page.getByRole("button", { name: "Enviar" }).click();
  await expect(talk.getByText("Corrí la puerta 50 cm a la derecha.")).toBeVisible();

  await other.getByRole("button", { name: "Está bien" }).click();
  await expect(other.getByText("El plano cambió en otra pantalla.")).toBeVisible();
  await expect(
    other
      .getByRole("region", { name: "Asistente" })
      .getByText("Corrí la puerta 50 cm a la derecha."),
  ).toBeVisible();
  expect(await doorOffsets(planId)).toEqual([undefined, 675]);
});

test("el arquitecto le enseña algo a la app y después lo borra", async ({ page }) => {
  const lesson = `LF es lavafondos ${Date.now()}`;
  await login(page, E2E_ARCHITECT_EMAIL, e2ePassword("ARCHITECT"));
  await expect(page).toHaveURL(/\/inicio$/);
  await page.getByRole("link", { name: "Lo que aprendí" }).click();
  await page.getByLabel("Enséñeme algo").fill(lesson);
  await page.getByRole("button", { name: "Guardar" }).click();
  const row = page.getByRole("listitem").filter({ hasText: lesson });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: `Olvidar: ${lesson}` }).click();
  await expect(row).toHaveCount(0);
});

test("solo lectura mira un plano, pero no puede cambiarlo ni saltándose la pantalla", async ({
  page,
}) => {
  await login(page, E2E_VIEWER_EMAIL, e2ePassword("VIEWER"));
  await expect(page).toHaveURL(/\/inicio$/);
  const reply = await page.request.post("/api/planos", { multipart: { said: "una cocina" } });
  expect(reply.status()).toBe(403);
  await page.goto("/aprendido");
  await expect(page.getByLabel("Enséñeme algo")).toHaveCount(0);
});
