import { expect, test } from "@playwright/test";

import { signInAsAdministrator } from "./support/admin-session";
import { extractLink, waitForEmail } from "./support/outbox";
import { writeSamplePdf } from "./support/sample-pdf";

// Runs after signing-flow.spec.ts, which sets up the install and its
// administrator.

const SIGNER_EMAIL = "paige.pages@example.com";

test("a page with no fields for the signer stays readable", async ({
  browser,
  page,
}, testInfo) => {
  await test.step("the sender puts the only field on the last page", async () => {
    await signInAsAdministrator(page);

    const pdfPath = await writeSamplePdf(testInfo.outputPath("pages.pdf"));

    await page.goto("/envelopes/new");
    await page.getByLabel("Titolo della busta").fill("Field on the last page");
    await page.getByLabel("Carica PDF").setInputFiles(pdfPath);
    await page.getByRole("button", { name: "Avanti ->" }).click();
    await expect(page).toHaveURL(/\/envelopes\/[^/]+\/signers$/);

    await page.getByLabel("Nome del firmatario 1").fill("Paige Pages");
    await page.getByLabel("Email del firmatario 1").fill(SIGNER_EMAIL);
    await page.getByRole("button", { name: "Avanti →" }).click();
    await expect(page).toHaveURL(/\/prepare$/);

    await page.getByRole("button", { name: "Pagina successiva" }).click();
    await expect(page.getByText("Pagina 2 di 2")).toBeVisible();
    await page.getByRole("button", { exact: true, name: "Firma" }).click();

    const placementTarget = page.getByLabel("Posiziona Firma a pagina 2");
    const box = await placementTarget.boundingBox();

    await placementTarget.click({
      position: { x: box!.width * 0.3, y: box!.height * 0.75 },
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

  await test.step("page 1 shows the document, and the toolbar says it has no fields", async () => {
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

    // The page opens on the signer's field.
    await expect(signerPage.getByText("Pagina 2 di 2")).toBeVisible();
    await expect(
      signerPage.getByText("Vista del firmatario attuale"),
    ).toBeVisible();

    await signerPage.getByRole("button", { name: "Pagina precedente" }).click();
    await expect(signerPage.getByText("Pagina 1 di 2")).toBeVisible();
    await expect(
      signerPage.getByText("Nessun campo in questa pagina"),
    ).toBeVisible();
    await expect(
      signerPage.getByText("No signer fields on this page"),
    ).toHaveCount(0);

    // Nothing sits on top of the page: its middle is the document itself.
    await expect
      .poll(() =>
        signerPage.evaluate(() => {
          const viewport = document.querySelector("[data-field-viewport]");
          const rect = viewport?.getBoundingClientRect();

          return rect
            ? document.elementFromPoint(
                rect.left + rect.width / 2,
                rect.top + rect.height / 2,
              )?.tagName
            : null;
        }),
      )
      .toBe("CANVAS");

    await signerContext.close();
  });
});
