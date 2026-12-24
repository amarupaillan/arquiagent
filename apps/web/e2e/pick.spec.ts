import { type CDPSession, expect, type Page, test } from "@playwright/test";

import { E2E_ARCHITECT_EMAIL, e2ePassword } from "./accounts";
import { login } from "./helpers";

test.use({ hasTouch: true });

const door = (page: Page) => page.getByRole("button", { name: /^Puerta,/ });

/** Un punto de la puerta, hacia adentro de la pieza: afuera va su cota, que se toca aparte. */
async function onDoor(page: Page): Promise<{ x: number; y: number }> {
  const box = await door(page).locator("polygon").first().boundingBox();
  if (!box) throw new Error("No se ve la puerta.");
  return { x: box.x + box.width / 2, y: box.y + box.height * 0.2 };
}

async function chooses(page: Page, cdp: CDPSession, how: "mouse" | "dedo" | "lápiz") {
  const chosen = door(page);
  await page.keyboard.press("Escape");
  await expect(chosen, how).toHaveAttribute("aria-pressed", "false");
  const { x, y } = await onDoor(page);
  if (how === "dedo") await page.touchscreen.tap(x, y);
  else if (how === "mouse") await page.mouse.click(x, y);
  else {
    for (const type of ["mousePressed", "mouseReleased"] as const) {
      const pen = { x, y, button: "left", clickCount: 1, pointerType: "pen" } as const;
      await cdp.send("Input.dispatchMouseEvent", { type, ...pen });
    }
  }
  await expect(chosen, how).toHaveAttribute("aria-pressed", "true", { timeout: 10_000 });
}

test("una pieza se elige con mouse, dedo y lápiz, también después de acercar", async ({ page }) => {
  test.setTimeout(90_000);
  await login(page, E2E_ARCHITECT_EMAIL, e2ePassword("ARCHITECT"));
  await expect(page).toHaveURL(/\/inicio$/);
  await page.goto("/planos/nuevo");
  await page.getByLabel("Foto del croquis").setInputFiles("e2e/fixtures/background.png");
  await page.getByLabel("Cuénteme qué es").fill("es la cocina, las medidas son por dentro");
  await page.getByRole("button", { name: "Pasar a plano" }).click();
  await page.getByRole("button", { name: "Está bien" }).click();
  await expect(page.getByRole("button", { name: "Está bien" })).toBeDisabled();

  const cdp = await page.context().newCDPSession(page);
  for (const how of ["mouse", "dedo", "lápiz"] as const) await chooses(page, cdp, how);

  // Dos dedos que se separan, como al acercar en el iPad.
  await page.keyboard.press("Escape");
  const percent = page.getByRole("group", { name: "Zoom del plano" });
  await expect(percent).toContainText("100%");
  const { x, y } = await onDoor(page);
  const fingers = (apart: number) => [
    { x: x - apart, y, id: 0 },
    { x: x + apart, y, id: 1 },
  ];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(40) });
  for (const apart of [50, 60, 70, 80]) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: fingers(apart) });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(percent).toContainText("200%");
  for (const how of ["mouse", "dedo", "lápiz"] as const) await chooses(page, cdp, how);
});
