import { expect, test } from "@playwright/test";

import { signInAsAdministrator } from "./support/admin-session";
import { extractLink, waitForEmail } from "./support/outbox";
import { writeSamplePdf } from "./support/sample-pdf";

// Runs after signing-flow.spec.ts, which sets up the install and its
// administrator.

const SIGNER_EMAIL = "reese.reload@example.com";
const ANSWER = "One answer before refresh";

test("a signer is asked before a reload throws away what they entered", async ({
  browser,
  page,
}, testInfo) => {
  await test.step("the sender sends a signature and a text field", async () => {
    await signInAsAdministrator(page);

    const pdfPath = await writeSamplePdf(testInfo.outputPath("reload.pdf"));

    await page.goto("/envelopes/new");
    await page.getByLabel("Titolo della busta").fill("Reload before finishing");
    await page.getByLabel("Carica PDF").setInputFiles(pdfPath);
    await page.getByRole("button", { name: "Avanti ->" }).click();
    await expect(page).toHaveURL(/\/envelopes\/[^/]+\/signers$/);

    await page.getByLabel("Nome del firmatario 1").fill("Reese Reload");
    await page.getByLabel("Email del firmatario 1").fill(SIGNER_EMAIL);
    await page.getByRole("button", { name: "Avanti →" }).click();
    await expect(page).toHaveURL(/\/prepare$/);

    const placementTarget = page.getByLabel("Posiziona Firma a pagina 1");

    await page.getByRole("button", { exact: true, name: "Firma" }).click();

    const box = await placementTarget.boundingBox();

    await placementTarget.click({
      position: { x: box!.width * 0.3, y: box!.height * 0.6 },
    });
    await page.getByRole("button", { exact: true, name: "Testo" }).click();
    await page.getByLabel("Posiziona Testo a pagina 1").click({
      position: { x: box!.width * 0.3, y: box!.height * 0.3 },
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

  await test.step("the signer fills both in, tries to reload, and stays", async () => {
    const invitation = await waitForEmail({
      template: "signing_invitation",
      to: SIGNER_EMAIL,
    });
    const signerContext = await browser.newContext({
      viewport: { height: 900, width: 1440 },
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
    await signerPage
      .getByRole("button", { exact: true, name: "Firma" })
      .click();
    await signerPage
      .getByRole("dialog", { name: "Aggiungi la tua firma" })
      .getByRole("button", { name: "Applica la firma" })
      .click();
    await signerPage.getByLabel("Inserisci il testo").fill(ANSWER);

    const finish = signerPage.getByRole("button", { name: "Termina" });

    await expect(finish).toBeEnabled();

    // The browser asks before leaving; the signer chooses to stay. The
    // question blocks the page, so it is answered as soon as it comes.
    const dialogTypes: string[] = [];

    signerPage.once("dialog", (dialog) => {
      dialogTypes.push(dialog.type());
      void dialog.dismiss();
    });
    await signerPage.evaluate(() => {
      window.location.reload();
    });
    await expect.poll(() => dialogTypes).toEqual(["beforeunload"]);

    await expect(signerPage.getByLabel("Inserisci il testo")).toHaveValue(
      ANSWER,
    );
    await expect(finish).toBeEnabled();

    // Finishing leaves the page with no question asked.
    await finish.click();
    await signerPage
      .getByRole("dialog", { name: "Terminare la firma?" })
      .getByRole("button", { name: "Termina la firma" })
      .click();
    await expect(signerPage).toHaveURL(/\/sign\/[^/]+\/done/);
    await signerContext.close();
  });
});
