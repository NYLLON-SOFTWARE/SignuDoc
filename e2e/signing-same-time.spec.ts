import { expect, type Browser, test } from "@playwright/test";

import { signInAsAdministrator } from "./support/admin-session";
import { extractLink, waitForEmail } from "./support/outbox";
import { writeSamplePdf } from "./support/sample-pdf";

// Runs after signing-flow.spec.ts, which sets up the install and its
// administrator.

const SIGNERS = [
  { email: "avery.together@example.com", name: "Avery Together" },
  { email: "blake.together@example.com", name: "Blake Together" },
  { email: "casey.after@example.com", name: "Casey After" },
] as const;

/** Opens a signer's invitation, applies their signature and finishes. */
async function signFromInvitation(browser: Browser, email: string) {
  const invitation = await waitForEmail({
    template: "signing_invitation",
    to: email,
  });
  const context = await browser.newContext({
    viewport: { height: 900, width: 1440 },
  });
  const signerPage = await context.newPage();

  await signerPage.goto(extractLink(invitation.text, "/sign/"));

  const consent = signerPage.getByRole("dialog", { name: "Prima di firmare" });

  await consent
    .getByRole("checkbox", {
      name: "Accetto l'uso di documenti e firme elettronici",
    })
    .check();
  await consent.getByRole("button", { name: "Accetta e continua" }).click();
  await expect(consent).toBeHidden();
  await signerPage.getByRole("button", { exact: true, name: "Firma" }).click();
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
}

async function waitForNoEmail(input: { template: string; to: string }) {
  await expect(waitForEmail(input, 1_500)).rejects.toThrow(/No "/);
}

test("two signers of one step sign in any order, then the next step is invited", async ({
  browser,
  page,
}, testInfo) => {
  await test.step("the sender puts the first two signers in one step", async () => {
    await signInAsAdministrator(page);

    const pdfPath = await writeSamplePdf(testInfo.outputPath("together.pdf"));

    await page.goto("/envelopes/new");
    await page
      .getByLabel("Titolo della busta")
      .fill("Signing at the same time");
    await page.getByLabel("Carica PDF").setInputFiles(pdfPath);
    await page.getByRole("button", { name: "Avanti ->" }).click();
    await expect(page).toHaveURL(/\/envelopes\/[^/]+\/signers$/);

    for (const [index, signer] of SIGNERS.entries()) {
      if (index > 0) {
        await page
          .getByRole("button", { name: "+ Aggiungi un altro firmatario" })
          .click();
      }

      await page
        .getByLabel(`Nome del firmatario ${String(index + 1)}`)
        .fill(signer.name);
      await page
        .getByLabel(`Email del firmatario ${String(index + 1)}`)
        .fill(signer.email);
    }

    await page
      .getByRole("checkbox", { name: "Firma insieme al firmatario 1" })
      .check();
    await expect(
      page.getByRole("checkbox", { name: "Firma insieme al firmatario 2" }),
    ).not.toBeChecked();
    await page.getByRole("button", { name: "Avanti →" }).click();
    await expect(page).toHaveURL(/\/prepare$/);

    const placementTarget = page.getByLabel("Posiziona Firma a pagina 1");

    for (const [index, signer] of SIGNERS.entries()) {
      await page
        .getByRole("button", {
          name: new RegExp(`${signer.name} \\d+ camp[oi] posizionat[oi]`),
        })
        .click();
      await page.getByRole("button", { exact: true, name: "Firma" }).click();

      const box = await placementTarget.boundingBox();

      await placementTarget.click({
        position: {
          x: box!.width * 0.3,
          y: box!.height * (0.2 + index * 0.25),
        },
      });
      await expect(page.getByRole("status")).toHaveText("Salvato");
    }

    await page.getByRole("button", { name: "Avanti →" }).click();
    await expect(page).toHaveURL(/\/review$/);
    await expect(
      page.getByText("tutti i firmatari con il numero 1 ricevono un'email", {
        exact: false,
      }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Invia busta" }).click();

    const confirmation = page.getByRole("dialog", {
      name: "Inviare questa busta?",
    });

    await expect(confirmation).toContainText(
      "Avery Together e Blake Together riceveranno subito la notifica, per firmare contemporaneamente.",
    );
    await confirmation.getByRole("checkbox").check();
    await confirmation.getByRole("button", { name: "Invia ora" }).click();
    await expect(page).toHaveURL(/\/envelopes\/[^/]+$/);
  });

  await test.step("both of the first step are invited, the third is not yet", async () => {
    await waitForEmail({
      template: "signing_invitation",
      to: SIGNERS[0].email,
    });
    await waitForEmail({
      template: "signing_invitation",
      to: SIGNERS[1].email,
    });
    await waitForNoEmail({
      template: "signing_invitation",
      to: SIGNERS[2].email,
    });
  });

  await test.step("the second signer signs first; the third still waits", async () => {
    await signFromInvitation(browser, SIGNERS[1].email);
    await waitForNoEmail({
      template: "signing_invitation",
      to: SIGNERS[2].email,
    });
  });

  await test.step("once the first signs too, the third is invited and finishes it", async () => {
    await signFromInvitation(browser, SIGNERS[0].email);
    await signFromInvitation(browser, SIGNERS[2].email);
    await waitForEmail({
      template: "completion_notification",
      to: SIGNERS[2].email,
    });
  });
});
