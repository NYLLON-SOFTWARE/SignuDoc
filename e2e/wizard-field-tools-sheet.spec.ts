import { expect, test } from "@playwright/test";

import { signInAsAdministrator } from "./support/admin-session";
import { writeSamplePdf } from "./support/sample-pdf";

// Runs after signing-flow.spec.ts, which sets up the install and its
// administrator.

test("on a short phone the Field tools sheet keeps Done in view, and Escape closes it", async ({
  page,
}, testInfo) => {
  await signInAsAdministrator(page);

  const pdfPath = await writeSamplePdf(testInfo.outputPath("tools.pdf"));

  await page.goto("/envelopes/new");
  await page.getByLabel("Titolo della busta").fill("Field tools on a phone");
  await page.getByLabel("Carica PDF").setInputFiles(pdfPath);
  await page.getByRole("button", { name: "Avanti ->" }).click();
  await expect(page).toHaveURL(/\/envelopes\/[^/]+\/signers$/);

  await page.getByLabel("Nome del firmatario 1").fill("Robin Phone");
  await page
    .getByLabel("Email del firmatario 1")
    .fill("robin.phone@example.com");
  await page.getByRole("button", { name: "Avanti →" }).click();
  await expect(page).toHaveURL(/\/prepare$/);
  await expect(
    page.getByRole("img", { name: "Pagina 1 del PDF" }),
  ).toBeVisible();

  // A short, narrow phone screen, as in the report.
  await page.setViewportSize({ height: 500, width: 390 });

  const openTools = page.getByRole("button", { name: "Apri strumenti campo" });
  const sheet = page.getByRole("dialog", { name: "Strumenti campo" });
  const done = sheet.getByRole("button", { exact: true, name: "Fine" });

  // Choose a tool first, so the test can see that closing the sheet
  // keeps it chosen.
  await openTools.click();
  await sheet.getByRole("button", { exact: true, name: "Firma" }).click();
  await expect(sheet).toBeHidden();

  await openTools.click();
  await expect(sheet).toBeVisible();
  // Opening the sheet moves focus into it.
  await expect
    .poll(() =>
      sheet.evaluate((element) => element.contains(document.activeElement)),
    )
    .toBe(true);

  // The whole sheet, and its Done button, fit on the screen.
  const sheetBox = await sheet.boundingBox();
  const doneBox = await done.boundingBox();

  expect(sheetBox).not.toBeNull();
  expect(doneBox).not.toBeNull();
  expect(sheetBox!.y).toBeGreaterThanOrEqual(0);
  expect(doneBox!.y).toBeGreaterThanOrEqual(0);
  expect(doneBox!.y + doneBox!.height).toBeLessThanOrEqual(500);

  // The tools below the fold can still be reached, by scrolling the sheet.
  await sheet
    .getByRole("button", { exact: true, name: "Elenco a discesa" })
    .scrollIntoViewIfNeeded();
  await expect(
    sheet.getByRole("button", { exact: true, name: "Elenco a discesa" }),
  ).toBeInViewport();
  await expect(done).toBeInViewport();

  await done.click();
  await expect(sheet).toBeHidden();
  await expect(openTools).toBeFocused();

  await openTools.click();
  await expect(sheet).toBeVisible();
  // Done and Escape close the sheet without changing the chosen tool.
  await expect(
    sheet.getByRole("button", { exact: true, name: "Firma" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(openTools).toBeFocused();

  // On a taller phone, choosing another tool still starts placing it.
  await page.setViewportSize({ height: 844, width: 390 });
  await openTools.click();
  await expect(
    sheet.getByRole("button", { exact: true, name: "Firma" }),
  ).toHaveAttribute("aria-pressed", "true");
  await sheet.getByRole("button", { exact: true, name: "Data" }).click();
  await expect(sheet).toBeHidden();
  await openTools.click();
  await expect(
    sheet.getByRole("button", { exact: true, name: "Data" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    sheet.getByRole("button", { exact: true, name: "Firma" }),
  ).toHaveAttribute("aria-pressed", "false");
  await done.click();
  await expect(openTools).toBeFocused();

  // Growing the window to the desktop layout, which hides the sheet, closes
  // it, so it no longer holds Tab or Escape.
  await openTools.click();
  await expect(sheet).toBeVisible();
  await page.setViewportSize({ height: 900, width: 1440 });
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  await page.setViewportSize({ height: 844, width: 390 });
  await expect(sheet).toBeHidden();
});
