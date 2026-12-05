import { expect, test } from "@playwright/test";

import { signInAsAdministrator } from "./support/admin-session";
import { extractLink, waitForEmail } from "./support/outbox";
import { writeSamplePdf } from "./support/sample-pdf";

// Runs after signing-flow.spec.ts, which sets up the install and its
// administrator.

const TITLE = "SAMPLE - Policy Acknowledgement (training)";
const SIGNER_EMAIL = "harper.header@example.com";

test("on a wide screen a completed envelope's buttons wrap instead of covering its title", async ({
  browser,
  page,
}, testInfo) => {
  let envelopeId = "";

  await test.step("the sender sends a document and the signer finishes it", async () => {
    await signInAsAdministrator(page);

    const pdfPath = await writeSamplePdf(testInfo.outputPath("header.pdf"));

    await page.goto("/envelopes/new");
    await page.getByLabel("Titolo della busta").fill(TITLE);
    await page.getByLabel("Carica PDF").setInputFiles(pdfPath);
    await page.getByRole("button", { name: "Avanti ->" }).click();
    await expect(page).toHaveURL(/\/envelopes\/[^/]+\/signers$/);
    envelopeId = /\/envelopes\/([^/]+)\/signers$/.exec(page.url())?.[1] ?? "";

    await page.getByLabel("Nome del firmatario 1").fill("Harper Header");
    await page.getByLabel("Email del firmatario 1").fill(SIGNER_EMAIL);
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
    await confirmation.getByRole("button", { name: "Invia ora" }).click();
    await expect(page).toHaveURL(new RegExp(`/envelopes/${envelopeId}$`));

    const invitation = await waitForEmail({
      template: "signing_invitation",
      to: SIGNER_EMAIL,
    });
    const signerContext = await browser.newContext();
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
    await signerContext.close();
  });

  for (const width of [1424, 1044]) {
    await test.step(`at ${String(width)} px nothing covers the title`, async () => {
      await page.setViewportSize({ height: 900, width });
      await page.goto(`/envelopes/${envelopeId}`);

      const heading = page.getByRole("heading", { level: 1, name: TITLE });

      await expect(heading).toBeVisible();
      await expect(page.getByText("Scarica certificato").first()).toBeVisible();

      const layout = await heading.evaluate((title) => {
        const header = title.closest("section")!;
        const titleBox = title.getBoundingClientRect();
        const overlaps = [
          ...header.querySelectorAll<HTMLElement>("a, button"),
        ].filter((control) => {
          if (control.textContent?.startsWith("←")) {
            return false;
          }

          const box = control.getBoundingClientRect();

          return (
            box.width > 0 &&
            box.left < titleBox.right &&
            box.right > titleBox.left &&
            box.top < titleBox.bottom &&
            box.bottom > titleBox.top
          );
        });

        return {
          overflows: title.scrollWidth > title.clientWidth,
          overlaps: overlaps.map((control) => control.textContent),
          width: titleBox.width,
        };
      });

      expect(layout.overlaps).toEqual([]);
      expect(layout.overflows).toBe(false);
      expect(layout.width).toBeGreaterThan(200);
    });
  }
});
