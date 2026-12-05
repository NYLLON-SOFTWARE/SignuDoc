import { expect, test } from "@playwright/test";

import { signInAsAdministrator } from "./support/admin-session";
import { writeSamplePdf } from "./support/sample-pdf";

// Runs after signing-flow.spec.ts, which sets up the install and its
// administrator.

test("Back from Place fields keeps a field placed just before it", async ({
  page,
}, testInfo) => {
  // The page's clock runs as usual until it is paused below.
  await page.clock.install();
  await signInAsAdministrator(page);

  const pdfPath = await writeSamplePdf(testInfo.outputPath("back.pdf"));

  await page.goto("/envelopes/new");
  await page.getByLabel("Titolo della busta").fill("Placed then back");
  await page.getByLabel("Carica PDF").setInputFiles(pdfPath);
  await page.getByRole("button", { name: "Avanti ->" }).click();
  await expect(page).toHaveURL(/\/envelopes\/[^/]+\/signers$/);

  const envelopeId =
    /\/envelopes\/([^/]+)\/signers$/.exec(page.url())?.[1] ?? "";

  await page.getByLabel("Nome del firmatario 1").fill("Bailey Back");
  await page
    .getByLabel("Email del firmatario 1")
    .fill("bailey.back@example.com");
  await page.getByRole("button", { name: "Avanti →" }).click();
  await expect(page).toHaveURL(/\/prepare$/);
  await expect(
    page.getByRole("img", { name: "Pagina 1 del PDF" }),
  ).toBeVisible();

  const back = page.getByRole("link", { exact: true, name: "Indietro" });
  const backBox = await back.boundingBox();

  await page.getByRole("button", { exact: true, name: "Firma" }).click();

  const placementTarget = page.getByLabel("Posiziona Firma a pagina 1");
  const box = await placementTarget.boundingBox();

  expect(box).not.toBeNull();
  expect(backBox).not.toBeNull();
  // Stop the page's timers, so the autosave cannot run before Back is
  // clicked: only Back's own save can keep the field.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  await placementTarget.click({
    position: { x: box!.width * 0.3, y: box!.height * 0.6 },
  });
  await expect(
    page.getByRole("button", { name: "Bailey Back · Firma" }),
  ).toBeVisible();
  await page.mouse.click(
    backBox!.x + backBox!.width / 2,
    backBox!.y + backBox!.height / 2,
  );
  await page.clock.resume();
  await expect(page).toHaveURL(new RegExp(`/envelopes/${envelopeId}/signers$`));

  await page.goto(`/envelopes/${envelopeId}/prepare`);
  await expect(
    page.getByRole("button", { name: "Bailey Back · Firma" }),
  ).toBeVisible();
});
