import { expect, test } from "@playwright/test";

import { signInAsAdministrator } from "./support/admin-session";
import { writeSamplePdf } from "./support/sample-pdf";

// Runs after signing-flow.spec.ts, which sets up the install and its
// administrator.

// 120 letters with no space: a title the form accepts, and one word the
// confirmation dialog has to break.
const LONG_TITLE = "W".repeat(120);

for (const width of [1440, 1024]) {
  test(`a long unbroken title keeps Send now on screen at ${String(width)} px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ height: 850, width });
    await signInAsAdministrator(page);

    const pdfPath = await writeSamplePdf(testInfo.outputPath("long.pdf"));

    await page.goto("/envelopes/new");
    await page.getByLabel("Titolo della busta").fill(LONG_TITLE);
    await page.getByLabel("Carica PDF").setInputFiles(pdfPath);
    await page.getByRole("button", { name: "Avanti ->" }).click();
    await expect(page).toHaveURL(/\/envelopes\/[^/]+\/signers$/);

    await page.getByLabel("Nome del firmatario 1").fill("Wren Wide");
    await page
      .getByLabel("Email del firmatario 1")
      .fill("wren.wide@example.com");
    await page.getByRole("button", { name: "Avanti →" }).click();
    await expect(page).toHaveURL(/\/prepare$/);

    await page.getByRole("button", { exact: true, name: "Firma" }).click();

    const placementTarget = page.getByLabel("Posiziona Firma a pagina 1");
    const box = await placementTarget.boundingBox();

    await placementTarget.click({
      position: { x: box!.width * 0.3, y: box!.height * 0.6 },
    });
    await expect(page.getByRole("status")).toHaveText("Salvato");
    await page.getByRole("button", { name: "Avanti →" }).click();
    await expect(page).toHaveURL(/\/review$/);
    await page.getByRole("button", { name: "Invia busta" }).click();

    const confirmation = page.getByRole("dialog", {
      name: "Inviare questa busta?",
    });

    await confirmation.getByRole("checkbox").check();

    const dialogBox = await confirmation.boundingBox();
    const sendNow = confirmation.getByRole("button", { name: "Invia ora" });
    const sendBox = await sendNow.boundingBox();

    // The dialog and its button stay inside the window, and the whole
    // title is inside the dialog.
    expect(dialogBox!.x).toBeGreaterThanOrEqual(0);
    expect(dialogBox!.x + dialogBox!.width).toBeLessThanOrEqual(width);
    expect(sendBox!.x + sendBox!.width).toBeLessThanOrEqual(width);
    expect(
      await confirmation.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    await expect(confirmation).toContainText(LONG_TITLE);
    await sendNow.click({ trial: true });
  });
}
