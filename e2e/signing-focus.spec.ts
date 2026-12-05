import { expect, test } from "@playwright/test";

import { signInAsAdministrator } from "./support/admin-session";
import { extractLink, waitForEmail } from "./support/outbox";
import { writeSamplePdf } from "./support/sample-pdf";

// Runs after signing-flow.spec.ts, which sets up the install and its
// administrator.

const SIGNER_EMAIL = "fern.focus@example.com";

test("closing the signature dialog puts focus back on the field that opened it", async ({
  browser,
  page,
}, testInfo) => {
  await test.step("the sender sends a signature field", async () => {
    await signInAsAdministrator(page);

    const pdfPath = await writeSamplePdf(testInfo.outputPath("focus.pdf"));

    await page.goto("/envelopes/new");
    await page.getByLabel("Titolo della busta").fill("Keyboard focus");
    await page.getByLabel("Carica PDF").setInputFiles(pdfPath);
    await page.getByRole("button", { name: "Avanti ->" }).click();
    await expect(page).toHaveURL(/\/envelopes\/[^/]+\/signers$/);

    await page.getByLabel("Nome del firmatario 1").fill("Fern Focus");
    await page.getByLabel("Email del firmatario 1").fill(SIGNER_EMAIL);
    await page.getByRole("button", { name: "Avanti →" }).click();
    await expect(page).toHaveURL(/\/prepare$/);

    const placementTarget = page.getByLabel("Posiziona Firma a pagina 1");

    await page.getByRole("button", { exact: true, name: "Firma" }).click();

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
    await confirmation.getByRole("button", { name: "Invia ora" }).click();
    await expect(page).toHaveURL(/\/envelopes\/[^/]+$/);
  });

  await test.step("Escape and Apply both return focus to the field", async () => {
    const invitation = await waitForEmail({
      template: "signing_invitation",
      to: SIGNER_EMAIL,
    });
    const signerContext = await browser.newContext({
      viewport: { height: 844, width: 390 },
    });
    const signerPage = await signerContext.newPage();

    await signerPage.goto(extractLink(invitation.text, "/sign/"));

    const consent = signerPage.getByRole("dialog", {
      name: "Prima di firmare",
    });

    await consent
      .getByRole("checkbox", {
        name: "Accetto l'uso di documenti e firme elettronici",
      })
      .check();
    await consent.getByRole("button", { name: "Accetta e continua" }).click();
    await expect(consent).toBeHidden();

    const field = signerPage.getByRole("button", {
      exact: true,
      name: "Firma",
    });
    const dialog = signerPage.getByRole("dialog", {
      name: "Aggiungi la tua firma",
    });

    await field.focus();
    await expect(field).toBeFocused();
    await signerPage.keyboard.press("Enter");
    await expect(dialog).toBeVisible();
    await signerPage.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(field).toBeFocused();

    // The next Tab carries on from the field, not from the top of the page.
    await signerPage.keyboard.press("Tab");
    expect(
      await signerPage.evaluate(
        () => document.activeElement?.closest("header") === null,
      ),
    ).toBe(true);

    await field.focus();
    await signerPage.keyboard.press("Enter");
    await dialog.getByRole("button", { name: "Applica la firma" }).click();
    await expect(dialog).toBeHidden();
    await expect(field).toBeFocused();

    await signerContext.close();
  });
});
