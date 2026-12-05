import {
  type Browser,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { signInAsAdministrator } from "./support/admin-session";
import { extractLink, waitForEmail } from "./support/outbox";
import { writeSamplePdf } from "./support/sample-pdf";

// Runs after signing-flow.spec.ts, which sets up the install and its
// administrator.

const SIGNER_EMAIL = "sam.small@example.com";

async function dragBy(page: Page, handle: Locator, dx: number, dy: number) {
  const box = (await handle.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 8 });
  await page.mouse.up();
}

test("a small date box still shows its label and its date", async ({
  browser,
  page,
}, testInfo) => {
  await test.step("the sender shrinks a date box and still sees its label", async () => {
    await signInAsAdministrator(page);
    await page.goto("/envelopes/new");
    await page.getByLabel("Titolo della busta").fill("Small date box");
    await page
      .getByLabel("Carica PDF")
      .setInputFiles(await writeSamplePdf(testInfo.outputPath("small.pdf")));
    await page.getByRole("button", { name: "Avanti ->" }).click();
    await page.getByLabel("Nome del firmatario 1").fill("Sam Small");
    await page.getByLabel("Email del firmatario 1").fill(SIGNER_EMAIL);
    await page.getByRole("button", { name: "Avanti →" }).click();
    await expect(page).toHaveURL(/\/prepare$/);

    await page.getByRole("button", { exact: true, name: "Firma" }).click();

    const target = page.getByLabel("Posiziona Firma a pagina 1");
    const box = (await target.boundingBox())!;

    await target.click({
      position: { x: box.width * 0.4, y: box.height * 0.3 },
    });
    await expect(page.getByRole("status")).toHaveText("Salvato");
    await page
      .getByRole("button", { exact: true, name: "Data" })
      .first()
      .click();
    await page
      .getByLabel("Posiziona Data a pagina 1")
      .click({ position: { x: box.width * 0.4, y: box.height * 0.4 } });
    await expect(page.getByRole("status")).toHaveText("Salvato");

    const dateField = page.getByRole("button", { name: "Sam Small · Data" });
    const before = (await dateField.boundingBox())!;

    // Shorter and narrower than the size below which the label used to hide.
    await dragBy(
      page,
      page.getByRole("button", {
        name: "Ridimensiona il campo Data dall'angolo in basso a destra",
      }),
      -before.width * 0.4,
      -before.height * 0.4,
    );
    await expect(page.getByRole("status")).toHaveText("Salvato");
    await expect(dateField.getByText("Data", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Avanti →" }).click();
    await page.getByRole("button", { name: "Invia busta" }).click();

    const confirmation = page.getByRole("dialog", {
      name: "Inviare questa busta?",
    });

    await confirmation.getByRole("checkbox").check();
    await confirmation.getByRole("button", { name: "Invia ora" }).click();
    await expect(page).toHaveURL(/\/envelopes\/[^/]+$/);
  });

  await test.step("the signer sees the whole date in the small box", async () => {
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

    const date = signerPage
      .locator("[data-signing-field] p")
      .filter({ hasText: /^\d{1,2} [a-z]+ \d{4}$/ });

    await expect(date).toBeVisible();

    // Not cut off: the text fits inside its box.
    const fits = await date.evaluate(
      (element) => element.scrollWidth <= element.clientWidth + 1,
    );

    expect(fits).toBe(true);
    await signerContext.close();
  });
});

/** Opens a signer's invitation and agrees to sign electronically. */
async function openInvitation(browser: Browser, email: string) {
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

  return { context, signerPage };
}

// Chinese and Japanese characters are about twice as wide as Latin ones.
const LONG_JAPANESE_NAME = "長谷川左衛門太郎右衛門之助介之丞山田花子";

test("a long Japanese name fits its box, and a later signer sees an earlier typed signature centred", async ({
  browser,
  page,
}, testInfo) => {
  const second = { email: "sora.second@example.com", name: "Sora Second" };
  const firstEmail = "hanako.first@example.com";

  await test.step("the sender places a name and a signature for each signer", async () => {
    await signInAsAdministrator(page);
    await page.goto("/envelopes/new");
    await page.getByLabel("Titolo della busta").fill("Wide name");
    await page
      .getByLabel("Carica PDF")
      .setInputFiles(await writeSamplePdf(testInfo.outputPath("wide.pdf")));
    await page.getByRole("button", { name: "Avanti ->" }).click();
    await page.getByLabel("Nome del firmatario 1").fill(LONG_JAPANESE_NAME);
    await page.getByLabel("Email del firmatario 1").fill(firstEmail);
    await page
      .getByRole("button", { name: "+ Aggiungi un altro firmatario" })
      .click();
    await page.getByLabel("Nome del firmatario 2").fill(second.name);
    await page.getByLabel("Email del firmatario 2").fill(second.email);
    await page.getByRole("button", { name: "Avanti →" }).click();
    await expect(page).toHaveURL(/\/prepare$/);

    const place = async (tool: string, signer: string, y: number) => {
      await page
        .getByRole("button", {
          name: new RegExp(`${signer} \\d+ camp[oi] posizionat[oi]`),
        })
        .click();
      await page
        .getByRole("button", { exact: true, name: tool })
        .first()
        .click();

      const target = page.getByLabel(`Posiziona ${tool} a pagina 1`);
      const box = (await target.boundingBox())!;

      await target.click({
        position: { x: box.width * 0.4, y: box.height * y },
      });
      await expect(page.getByRole("status")).toHaveText("Salvato");
    };

    await place("Firma", LONG_JAPANESE_NAME, 0.2);
    await place("Nome", LONG_JAPANESE_NAME, 0.3);
    await place("Firma", second.name, 0.5);
    await page.getByRole("button", { name: "Avanti →" }).click();
    await page.getByRole("button", { name: "Invia busta" }).click();

    const confirmation = page.getByRole("dialog", {
      name: "Inviare questa busta?",
    });

    await confirmation.getByRole("checkbox").check();
    await confirmation.getByRole("button", { name: "Invia ora" }).click();
    await expect(page).toHaveURL(/\/envelopes\/[^/]+$/);
  });

  await test.step("the first signer sees their whole name, then signs", async () => {
    const { context, signerPage } = await openInvitation(browser, firstEmail);
    const name = signerPage
      .locator("[data-signing-field] p")
      .filter({ hasText: LONG_JAPANESE_NAME });

    await expect(name).toBeVisible();
    await expect
      .poll(() =>
        name.evaluate(
          (element) => element.scrollWidth <= element.clientWidth + 1,
        ),
      )
      .toBe(true);

    await signerPage
      .getByRole("button", { exact: true, name: "Firma" })
      .click();
    const dialog = signerPage.getByRole("dialog", {
      name: "Aggiungi la tua firma",
    });

    // Short, so its box has room on both sides.
    await dialog.getByLabel("Digita la firma").fill("Hanako");
    await dialog.getByRole("button", { name: "Applica la firma" }).click();
    await signerPage.getByRole("button", { name: "Termina" }).click();
    await signerPage
      .getByRole("dialog", { name: "Terminare la firma?" })
      .getByRole("button", { name: "Termina la firma" })
      .click();
    await expect(signerPage).toHaveURL(/\/sign\/[^/]+\/done/);
    await context.close();
  });

  await test.step("the second signer sees the first typed signature centred", async () => {
    const { context, signerPage } = await openInvitation(browser, second.email);
    // The first signer's typed signature, locked, in the cursive font.
    const signature = signerPage
      .locator('[data-signing-field] p[style*="Snell Roundhand"]')
      .filter({ hasText: "Hanako" });

    await expect(signature).toBeVisible();

    const offset = await signature.evaluate((element) => {
      const box = element
        .closest("[data-signing-field]")!
        .getBoundingClientRect();
      const range = document.createRange();

      range.selectNodeContents(element);

      const text = range.getBoundingClientRect();

      return Math.abs(text.left + text.width / 2 - (box.left + box.width / 2));
    });

    expect(offset).toBeLessThan(3);
    await context.close();
  });
});
