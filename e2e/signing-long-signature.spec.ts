import { expect, test } from "@playwright/test";

import { signInAsAdministrator } from "./support/admin-session";
import { extractLink, waitForEmail } from "./support/outbox";
import { writeSamplePdf } from "./support/sample-pdf";

// Runs after signing-flow.spec.ts, which sets up the install and its
// administrator.

const SIGNER_EMAIL = "wren.wide@example.com";

test("a long typed signature keeps the signature dialog's buttons on a phone screen", async ({
  browser,
  page,
}, testInfo) => {
  await test.step("the sender sends a signature field", async () => {
    await signInAsAdministrator(page);

    const pdfPath = await writeSamplePdf(
      testInfo.outputPath("long-signature.pdf"),
    );

    await page.goto("/envelopes/new");
    await page.getByLabel("Titolo della busta").fill("Long typed signature");
    await page.getByLabel("Carica PDF").setInputFiles(pdfPath);
    await page.getByRole("button", { name: "Avanti ->" }).click();
    await expect(page).toHaveURL(/\/envelopes\/[^/]+\/signers$/);

    await page.getByLabel("Nome del firmatario 1").fill("Wren Wide");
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

  await test.step("an 80-character typed signature stays inside the dialog", async () => {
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

    await field.click();
    await expect(dialog).toBeVisible();

    const typed = dialog.getByLabel("Digita la firma");
    const longName = "W".repeat(80);

    await typed.fill(longName);
    await expect(typed).toHaveValue(longName);

    // Nothing in the dialog is wider than the dialog, so it never scrolls
    // sideways and every label stays on the 390 px screen.
    const widths = await dialog.evaluate((element) => ({
      client: element.clientWidth,
      scroll: element.scrollWidth,
    }));

    expect(widths.scroll).toBeLessThanOrEqual(widths.client);

    for (const control of [
      dialog.getByRole("tab", { name: "Digita" }),
      dialog.getByRole("tab", { name: "Disegna" }),
      dialog.getByRole("button", { name: "Applica la firma" }),
      dialog.getByRole("button", { name: "Annulla" }),
    ]) {
      const box = await control.boundingBox();

      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(390);
    }

    // The whole value is still applied.
    await dialog.getByRole("button", { name: "Applica la firma" }).click();
    await expect(dialog).toBeHidden();

    await signerContext.close();
  });
});
