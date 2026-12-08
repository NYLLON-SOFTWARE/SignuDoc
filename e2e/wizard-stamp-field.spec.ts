import { writeFile } from "node:fs/promises";
import { deflateSync } from "node:zlib";

import { expect, test } from "@playwright/test";

import { signInAsAdministrator } from "./support/admin-session";
import { extractLink, waitForEmail } from "./support/outbox";
import { writeSamplePdf } from "./support/sample-pdf";

// Runs after signing-flow.spec.ts, which sets up the install and its
// administrator.

const SIGNER_EMAIL = "sasha.stamp@example.com";

/** A red square on white paper, as a photo of a stamp might be. */
async function writeStampPng(filePath: string) {
  const size = 64;
  const rows: Buffer[] = [];

  for (let y = 0; y < size; y += 1) {
    const row = Buffer.alloc(1 + size * 3, 255);

    row[0] = 0;
    for (let x = 16; x < 48 && y >= 16 && y < 48; x += 1) {
      row[1 + x * 3] = 200;
      row[2 + x * 3] = 20;
      row[3 + x * 3] = 30;
    }
    rows.push(row);
  }

  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;

    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }

    return c >>> 0;
  });
  const crc = (bytes: Buffer) => {
    let c = 0xffffffff;

    for (const byte of bytes) {
      c = crcTable[(c ^ byte) & 0xff]! ^ (c >>> 8);
    }

    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    const sum = Buffer.alloc(4);
    const typed = Buffer.concat([Buffer.from(type, "ascii"), data]);

    length.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc(typed));

    return Buffer.concat([length, typed, sum]);
  };
  const header = Buffer.alloc(13);

  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // RGB

  await writeFile(
    filePath,
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk("IHDR", header),
      chunk("IDAT", deflateSync(Buffer.concat(rows))),
      chunk("IEND", Buffer.alloc(0)),
    ]),
  );

  return filePath;
}

test("a signer uploads their stamp into a stamp field", async ({
  browser,
  page,
}, testInfo) => {
  await test.step("the sender places a signature and a stamp", async () => {
    await signInAsAdministrator(page);

    const pdfPath = await writeSamplePdf(testInfo.outputPath("stamp.pdf"));

    await page.goto("/envelopes/new");
    await page.getByLabel("Envelope title").fill("A stamped contract");
    await page.getByLabel("Upload PDF").setInputFiles(pdfPath);
    await page.getByRole("button", { name: "Next ->" }).click();
    await expect(page).toHaveURL(/\/envelopes\/[^/]+\/signers$/);

    await page.getByLabel("Signer 1 name").fill("Sasha Stamp");
    await page.getByLabel("Signer 1 email").fill(SIGNER_EMAIL);
    await page.getByRole("button", { name: "Next →" }).click();
    await expect(page).toHaveURL(/\/prepare$/);
    await expect(
      page.getByRole("img", { name: "Rendered PDF page 1" }),
    ).toBeVisible();

    const place = async (tool: string, x: number, y: number) => {
      await page.getByRole("button", { exact: true, name: tool }).click();

      const target = page.getByLabel(`Place ${tool} on page 1`);
      const box = await target.boundingBox();

      expect(box).not.toBeNull();
      await target.click({
        position: { x: box!.width * x, y: box!.height * y },
      });
    };

    await place("Signature", 0.3, 0.75);
    await place("Stamp", 0.7, 0.75);
    await expect(page.getByText("2 fields placed").first()).toBeVisible();
    await expect(page.getByRole("status")).toHaveText("Saved");

    await page.getByRole("button", { name: "Next →" }).click();
    await expect(page).toHaveURL(/\/review$/);
    await page.getByRole("button", { name: "Send envelope" }).click();

    const confirmation = page.getByRole("dialog", {
      name: "Send this envelope?",
    });

    await confirmation.getByRole("checkbox").check();
    await confirmation.getByRole("button", { name: "Send now" }).click();
    await expect(page).toHaveURL(/\/envelopes\/[^/]+$/);
  });

  await test.step("the signer can finish only once the stamp is added", async () => {
    const invitation = await waitForEmail({
      template: "signing_invitation",
      to: SIGNER_EMAIL,
    });
    const context = await browser.newContext({
      viewport: { height: 900, width: 1440 },
    });
    const signer = await context.newPage();

    await signer.goto(extractLink(invitation.text, "/sign/"));

    const consent = signer.getByRole("dialog", { name: "Before you sign" });

    await consent
      .getByRole("checkbox", {
        name: "I agree to use electronic records and signatures",
      })
      .check();
    await consent.getByRole("button", { name: "Agree and continue" }).click();
    await expect(consent).toBeHidden();

    await expect(signer.getByText("2 required remaining")).toBeVisible();
    await signer
      .getByRole("button", { exact: true, name: "Signature" })
      .click();
    await signer
      .getByRole("dialog", { name: "Add your signature" })
      .getByRole("button", { name: "Apply signature" })
      .click();

    const finish = signer.getByRole("button", { name: "Finish" });

    await expect(signer.getByText("1 required remaining")).toBeVisible();
    await expect(finish).toBeDisabled();

    await signer.getByRole("button", { exact: true, name: "Stamp" }).click();

    const dialog = signer.getByRole("dialog", { name: "Add your stamp" });
    const apply = dialog.getByRole("button", { name: "Apply stamp" });

    await expect(apply).toBeDisabled();
    await dialog
      .getByLabel("Choose a stamp image")
      .setInputFiles(
        await writeStampPng(testInfo.outputPath("company-stamp.png")),
      );
    await expect(
      dialog.getByRole("img", { name: "Uploaded stamp" }),
    ).toBeVisible();
    await apply.click();
    await expect(dialog).toBeHidden();

    await expect(
      signer.getByRole("img", { name: "Stamp preview" }),
    ).toBeVisible();
    await expect(finish).toBeEnabled();

    await finish.click();
    await signer
      .getByRole("dialog", { name: "Finish signing?" })
      .getByRole("button", { name: "Finish signing" })
      .click();
    await expect(signer).toHaveURL(/\/sign\/[^/]+\/done/);
    await context.close();
  });
});
