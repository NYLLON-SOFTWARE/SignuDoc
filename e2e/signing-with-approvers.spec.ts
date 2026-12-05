import { expect, test } from "@playwright/test";

import { signInAsAdministrator } from "./support/admin-session";
import { extractLink, waitForEmail } from "./support/outbox";
import { writeSamplePdf } from "./support/sample-pdf";

// Runs after signing-flow.spec.ts, which sets up the install and its
// administrator. A signer signs, then an approver approves and that
// finishes the envelope.

const SIGNER = { email: "sam.signer@example.com", name: "Sam Signer" };
const APPROVER = { email: "alex.approver@example.com", name: "Alex Approver" };

test("an approver approves after the signer, and that finishes the envelope", async ({
  browser,
  page,
}, testInfo) => {
  await test.step("the sender adds a signer and an approver", async () => {
    await signInAsAdministrator(page);

    const pdfPath = await writeSamplePdf(testInfo.outputPath("approval.pdf"));

    await page.goto("/envelopes/new");
    await page.getByLabel("Titolo della busta").fill("Needs an approval");
    await page.getByLabel("Carica PDF").setInputFiles(pdfPath);
    await page.getByRole("button", { name: "Avanti ->" }).click();
    await expect(page).toHaveURL(/\/envelopes\/[^/]+\/signers$/);

    await page.getByLabel("Nome del firmatario 1").fill(SIGNER.name);
    await page.getByLabel("Email del firmatario 1").fill(SIGNER.email);
    await page
      .getByRole("button", { name: "+ Aggiungi un altro firmatario" })
      .click();
    await page.getByLabel("Nome del firmatario 2").fill(APPROVER.name);
    await page.getByLabel("Email del firmatario 2").fill(APPROVER.email);
    await page.getByLabel("Ruolo del firmatario 2").selectOption("approver");
    await page.getByRole("button", { name: "Avanti →" }).click();
    await expect(page).toHaveURL(/\/prepare$/);

    // Only the signer gets fields; the approver is not offered.
    await expect(
      page.getByRole("button", {
        name: /Alex Approver \d+ camp[oi] posizionat[oi]/,
      }),
    ).toHaveCount(0);
    await page
      .getByRole("button", { name: /Sam Signer \d+ camp[oi] posizionat[oi]/ })
      .click();
    await page.getByRole("button", { exact: true, name: "Firma" }).click();

    const placementTarget = page.getByLabel("Posiziona Firma a pagina 1");
    const box = await placementTarget.boundingBox();

    await placementTarget.click({
      position: { x: box!.width * 0.3, y: box!.height * 0.3 },
    });
    await expect(page.getByRole("status")).toHaveText("Salvato");
    await page.getByRole("button", { name: "Avanti →" }).click();
    await expect(page).toHaveURL(/\/review$/);
    await page.getByRole("button", { name: "Invia busta" }).click();

    const confirmation = page.getByRole("dialog", {
      name: "Inviare questa busta?",
    });

    await expect(confirmation).toContainText(
      "verrà inviata a 1 firmatario e 1 approvatore.",
    );
    await expect(confirmation).toContainText(
      "La prima persona (Sam Signer) riceverà subito la notifica.",
    );
    await confirmation.getByRole("checkbox").check();
    await confirmation.getByRole("button", { name: "Invia ora" }).click();
    await expect(page).toHaveURL(/\/envelopes\/[^/]+$/);
  });

  await test.step("the signer signs", async () => {
    const invitation = await waitForEmail({
      template: "signing_invitation",
      to: SIGNER.email,
    });
    const context = await browser.newContext({
      viewport: { height: 900, width: 1440 },
    });
    const signerPage = await context.newPage();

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
    await signerPage.getByRole("button", { name: "Termina" }).click();
    await signerPage
      .getByRole("dialog", { name: "Terminare la firma?" })
      .getByRole("button", { name: "Termina la firma" })
      .click();
    await expect(signerPage).toHaveURL(/\/sign\/[^/]+\/done/);
    await context.close();
  });

  await test.step("the approver approves, which completes it", async () => {
    const invitation = await waitForEmail({
      template: "signing_invitation",
      to: APPROVER.email,
    });
    const context = await browser.newContext({
      viewport: { height: 900, width: 1440 },
    });
    const approverPage = await context.newPage();

    await approverPage.goto(extractLink(invitation.text, "/sign/"));

    const consent = approverPage.getByRole("dialog", {
      name: "Prima di approvare",
    });

    await consent
      .getByRole("checkbox", {
        name: "Accetto l'uso di documenti e firme elettronici",
      })
      .check();
    await consent.getByRole("button", { name: "Accetta e continua" }).click();
    await expect(consent).toBeHidden();
    await approverPage
      .getByRole("button", { exact: true, name: "Approva" })
      .click();
    await approverPage
      .getByRole("dialog", { name: "Approvare questo documento?" })
      .getByRole("button", { exact: true, name: "Approva" })
      .click();
    await expect(approverPage).toHaveURL(/\/sign\/[^/]+\/done/);
    await expect(
      approverPage.getByText("La tua approvazione per"),
    ).toBeVisible();
    await context.close();

    await waitForEmail({
      template: "completion_notification",
      to: APPROVER.email,
    });
  });
});
