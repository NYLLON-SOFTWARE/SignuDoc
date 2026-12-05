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

async function startEnvelope(
  page: Page,
  title: string,
  pdfPath: string,
  signers: readonly { email: string; name: string }[],
) {
  await signInAsAdministrator(page);
  await page.goto("/envelopes/new");
  await page.getByLabel("Titolo della busta").fill(title);
  await page.getByLabel("Carica PDF").setInputFiles(pdfPath);
  await page.getByRole("button", { name: "Avanti ->" }).click();
  await expect(page).toHaveURL(/\/signers$/);

  for (const [index, signer] of signers.entries()) {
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
}

async function place(page: Page, tool: string, signer: string, y: number) {
  await page
    .getByRole("button", {
      name: new RegExp(`${signer} \\d+ camp[oi] posizionat[oi]`),
    })
    .click();
  await page.getByRole("button", { exact: true, name: tool }).first().click();

  const target = page.getByLabel(`Posiziona ${tool} a pagina 1`);
  const box = (await target.boundingBox())!;

  await target.click({ position: { x: box.width * 0.3, y: box.height * y } });
  await expect(page.getByRole("status")).toHaveText("Salvato");
}

async function dragBy(page: Page, handle: Locator, dx: number, dy: number) {
  const box = (await handle.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 8 });
  await page.mouse.up();
}

async function send(page: Page) {
  await page.getByRole("button", { name: "Invia busta" }).click();

  const confirmation = page.getByRole("dialog", {
    name: "Inviare questa busta?",
  });

  await confirmation.getByRole("checkbox").check();
  await confirmation.getByRole("button", { name: "Invia ora" }).click();
  await expect(page).toHaveURL(/\/envelopes\/[^/]+$/);
}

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

test("an edit undone while it is being saved is saved as undone, and Saving... clears", async ({
  page,
}, testInfo) => {
  const signer = { email: "una.undo@example.com", name: "Una Undo" };

  await startEnvelope(
    page,
    "Undo while saving",
    await writeSamplePdf(testInfo.outputPath("undo.pdf")),
    [signer],
  );
  await page.getByRole("button", { name: "Avanti →" }).click();
  await expect(page).toHaveURL(/\/prepare$/);
  await place(page, "Testo", signer.name, 0.3);

  const required = page.getByRole("button", {
    exact: true,
    name: "Obbligatorio",
  });
  const optional = page.getByRole("button", {
    exact: true,
    name: "Facoltativo",
  });

  // A new text field starts optional.
  await expect(optional).toHaveAttribute("aria-pressed", "true");

  await test.step("undone before its autosave runs: nothing is sent, and it says Saved", async () => {
    let saves = 0;
    const countSaves = (request: { method(): string; url(): string }) => {
      if (request.method() === "PUT" && request.url().endsWith("/fields")) {
        saves += 1;
      }
    };

    // Let the save from placing the field finish first.
    await page.waitForTimeout(1000);
    page.on("request", countSaves);
    // Both within the autosave's half-second wait, as a quick double change.
    await page.evaluate(async () => {
      const button = (name: string) =>
        [...document.querySelectorAll("button")].find(
          (candidate) => candidate.textContent === name,
        );

      button("Obbligatorio")?.click();
      await new Promise((resolve) => setTimeout(resolve, 100));
      button("Facoltativo")?.click();
    });
    await expect(page.getByRole("status")).toHaveText("Salvato");
    await page.waitForTimeout(1000);
    page.off("request", countSaves);
    expect(saves).toBe(0);
  });

  await test.step("undone while its save is on the way: the undone version is what's kept", async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let isFirst = true;

    await page.route("**/api/envelopes/*/fields", async (route) => {
      if (isFirst && route.request().method() === "PUT") {
        isFirst = false;
        await held;
      }

      await route.continue();
    });

    const saving = page.waitForRequest(
      (request) =>
        request.method() === "PUT" && request.url().endsWith("/fields"),
    );

    await required.click();
    await saving;
    await optional.click();
    release();
    await expect(page.getByRole("status")).toHaveText("Salvato");
    await page.unrouteAll({ behavior: "wait" });

    await page.reload();
    await page.getByRole("button", { name: `${signer.name} · Testo` }).click();
    await expect(
      page.getByRole("button", { exact: true, name: "Facoltativo" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  await test.step("undone while its save is on the way, then Next: the undone version is what's kept", async () => {
    const prepareUrl = page.url();

    // Next needs a signature field for the signer; then back to the Text one.
    await place(page, "Firma", signer.name, 0.6);
    await page.getByRole("button", { name: `${signer.name} · Testo` }).click();
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let isFirst = true;

    await page.route("**/api/envelopes/*/fields", async (route) => {
      if (isFirst && route.request().method() === "PUT") {
        isFirst = false;
        await held;
      }

      await route.continue();
    });

    const saving = page.waitForRequest(
      (request) =>
        request.method() === "PUT" && request.url().endsWith("/fields"),
    );

    await page
      .getByRole("button", { exact: true, name: "Obbligatorio" })
      .click();
    await saving;
    await page
      .getByRole("button", { exact: true, name: "Facoltativo" })
      .click();
    // Next while the Required save is still held: the list on screen has to
    // be saved after it, not skipped because it matches the saved list.
    await page.getByRole("button", { name: "Avanti →" }).click();
    await page.waitForTimeout(300);
    release();
    await expect(page).toHaveURL(/\/review$/);
    await page.unrouteAll({ behavior: "wait" });

    await page.goto(prepareUrl);
    await page.getByRole("button", { name: `${signer.name} · Testo` }).click();
    await expect(
      page.getByRole("button", { exact: true, name: "Facoltativo" }),
    ).toHaveAttribute("aria-pressed", "true");
  });
});

test("approvers are counted apart from signers, and a shared step with one is not called signing", async ({
  page,
}, testInfo) => {
  const approver = { email: "ari.approver@example.com", name: "Ari Approver" };
  const sam = { email: "sam.same@example.com", name: "Sam Same" };
  const pat = { email: "pat.later@example.com", name: "Pat Later" };

  await startEnvelope(
    page,
    "Counted apart",
    await writeSamplePdf(testInfo.outputPath("counted.pdf")),
    [approver, sam, pat],
  );
  await page.getByLabel("Ruolo del firmatario 1").selectOption("approver");
  await page
    .getByRole("checkbox", { name: "Firma insieme al firmatario 1" })
    .check();
  await page.getByRole("button", { name: "Avanti →" }).click();
  await expect(page).toHaveURL(/\/prepare$/);
  await place(page, "Firma", sam.name, 0.3);
  await place(page, "Firma", pat.name, 0.5);
  await page.getByRole("button", { name: "Avanti →" }).click();
  await expect(page).toHaveURL(/\/review$/);

  await expect(page.getByText("2 firmatari · 1 approvatore")).toBeVisible();
  await send(page);
  await expect(
    page.getByText("Inviata a Ari Approver e Sam Same contemporaneamente"),
  ).toBeVisible();
  await expect(page.getByText(/per firmare contemporaneamente/)).toHaveCount(0);
});

test("a number too long for its box is flagged while typing, and a decline reason stops at its limit", async ({
  browser,
  page,
}, testInfo) => {
  const signer = { email: "nina.number@example.com", name: "Nina Number" };

  await test.step("the sender places a small number box", async () => {
    await startEnvelope(
      page,
      "Small number box",
      await writeSamplePdf(testInfo.outputPath("number.pdf")),
      [signer],
    );
    await page.getByRole("button", { name: "Avanti →" }).click();
    await expect(page).toHaveURL(/\/prepare$/);
    await place(page, "Firma", signer.name, 0.2);
    await place(page, "Numero", signer.name, 0.4);

    const numberField = page.getByRole("button", {
      name: `${signer.name} · Numero`,
    });
    const before = (await numberField.boundingBox())!;

    await dragBy(
      page,
      page.getByRole("button", {
        name: "Ridimensiona il campo Numero dall'angolo in basso a destra",
      }),
      -before.width * 0.75,
      -before.height * 0.5,
    );
    await expect(page.getByRole("status")).toHaveText("Salvato");
    await page.getByRole("button", { name: "Avanti →" }).click();
    await send(page);
  });

  await test.step("the signer is told while typing that the number doesn't fit", async () => {
    const { context, signerPage } = await openInvitation(browser, signer.email);
    const number = signerPage.locator("input[inputmode=decimal]");

    await number.fill("1234567890123456789012345678901234567890");
    await expect(number).toHaveAttribute("aria-invalid", "true");
    await expect(
      signerPage.getByText(/Un riquadro numerico a pagina 1 è pieno/),
    ).toBeVisible();

    await signerPage
      .getByRole("button", { exact: true, name: "Rifiuta" })
      .click();

    const reason = signerPage.getByLabel("Motivo (facoltativo)");

    await reason.fill("x".repeat(1100));
    expect((await reason.inputValue()).length).toBe(1000);
    await context.close();
  });
});

test("a name or address the server would refuse is marked beside its field (issue #211)", async ({
  page,
}, testInfo) => {
  await startEnvelope(
    page,
    "Marked beside the field",
    await writeSamplePdf(testInfo.outputPath("marked.pdf")),
    [{ email: "avery@example.com", name: "a".repeat(121) }],
  );

  const name = page.getByLabel("Nome del firmatario 1");
  const email = page.getByLabel("Email del firmatario 1");
  const next = page.getByRole("button", { name: "Avanti →" });

  // The same rules as the server: Next stays off and the field says why,
  // instead of a page alert after the server refuses it.
  await name.blur();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("Usa al massimo 120 caratteri")).toBeVisible();
  await expect(next).toBeDisabled();

  await name.fill("Avery Sender");
  await email.fill("a@b.c");
  await email.blur();
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await expect(name).not.toHaveAttribute("aria-invalid", "true");
  await expect(next).toBeDisabled();

  await email.fill("avery@example.com");
  await expect(next).toBeEnabled();
  await next.click();
  await expect(page).toHaveURL(/\/prepare$/);
});
