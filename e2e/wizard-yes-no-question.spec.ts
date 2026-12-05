import { expect, test } from "@playwright/test";

import { signInAsAdministrator } from "./support/admin-session";
import { extractLink, waitForEmail } from "./support/outbox";
import { writeSamplePdf } from "./support/sample-pdf";

// Runs after signing-flow.spec.ts, which sets up the install and its
// administrator.

const SIGNER_EMAIL = "yani.yesno@example.com";

test("a Yes/No question places two radio buttons, and the signer picks exactly one", async ({
  browser,
  page,
}, testInfo) => {
  await test.step("one click places a required Yes and No pair", async () => {
    await signInAsAdministrator(page);

    const pdfPath = await writeSamplePdf(testInfo.outputPath("yes-no.pdf"));

    await page.goto("/envelopes/new");
    await page.getByLabel("Titolo della busta").fill("A Yes/No question");
    await page.getByLabel("Carica PDF").setInputFiles(pdfPath);
    await page.getByRole("button", { name: "Avanti ->" }).click();
    await expect(page).toHaveURL(/\/envelopes\/[^/]+\/signers$/);

    await page.getByLabel("Nome del firmatario 1").fill("Yani Yesno");
    await page.getByLabel("Email del firmatario 1").fill(SIGNER_EMAIL);
    await page.getByRole("button", { name: "Avanti →" }).click();
    await expect(page).toHaveURL(/\/prepare$/);
    await expect(
      page.getByRole("img", { name: "Pagina 1 del PDF" }),
    ).toBeVisible();

    const place = async (tool: string, x: number, y: number) => {
      await page.getByRole("button", { exact: true, name: tool }).click();

      const target = page.getByLabel(`Posiziona ${tool} a pagina 1`);
      const box = await target.boundingBox();

      expect(box).not.toBeNull();
      await target.click({
        position: { x: box!.width * x, y: box!.height * y },
      });
    };

    await place("Firma", 0.3, 0.75);
    await place("Domanda sì/no", 0.15, 0.3);

    const yes = page.getByRole("button", {
      exact: true,
      name: "Yani Yesno · Pulsante di opzione: Sì",
    });
    const no = page.getByRole("button", {
      exact: true,
      name: "Yani Yesno · Pulsante di opzione: No",
    });

    await expect(yes).toBeVisible();
    await expect(no).toBeVisible();

    // "No" sits on the same line, to the right of "Yes".
    const yesBox = await yes.boundingBox();
    const noBox = await no.boundingBox();

    expect(Math.abs(yesBox!.y - noBox!.y)).toBeLessThan(2);
    expect(noBox!.x).toBeGreaterThan(yesBox!.x + yesBox!.width);

    // "Yes" is selected, and the group is ready to send as it is.
    await expect(
      page.getByRole("textbox", { name: "Significato del pulsante" }),
    ).toHaveValue("Sì");
    await expect(
      page
        .getByText("2 pulsanti in questo gruppo. Il firmatario ne sceglie uno.")
        .filter({ visible: true }),
    ).toBeVisible();
    await expect(page.getByText("3 campi posizionati").first()).toBeVisible();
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

  await test.step("the signer must answer, and one answer is enough", async () => {
    const invitation = await waitForEmail({
      template: "signing_invitation",
      to: SIGNER_EMAIL,
    });
    const context = await browser.newContext({
      viewport: { height: 900, width: 1440 },
    });
    const signer = await context.newPage();

    await signer.goto(extractLink(invitation.text, "/sign/"));

    const consent = signer.getByRole("dialog", { name: "Prima di firmare" });

    await consent
      .getByRole("checkbox", {
        name: "Accetto l'uso di documenti e firme elettronici",
      })
      .check();
    await consent.getByRole("button", { name: "Accetta e continua" }).click();
    await expect(consent).toBeHidden();

    // The signature and the question; the two buttons are one question.
    await expect(
      signer.getByText("Mancano 2 campi obbligatori").first(),
    ).toBeVisible();
    await signer.getByRole("button", { exact: true, name: "Firma" }).click();
    await signer
      .getByRole("dialog", { name: "Aggiungi la tua firma" })
      .getByRole("button", { name: "Applica la firma" })
      .click();
    await expect(
      signer.getByRole("button", { name: "Termina" }),
    ).toBeDisabled();

    await signer.getByRole("radio", { name: "No" }).click();
    await signer.getByRole("radio", { name: "Sì" }).click();
    await expect(signer.getByRole("radio", { name: "No" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    await expect(signer.getByRole("radio", { name: "Sì" })).toHaveAttribute(
      "aria-checked",
      "true",
    );

    await signer.getByRole("button", { name: "Termina" }).click();
    await signer
      .getByRole("dialog", { name: "Terminare la firma?" })
      .getByRole("button", { name: "Termina la firma" })
      .click();
    await expect(signer).toHaveURL(/\/sign\/[^/]+\/done/);
    await context.close();
  });
});
