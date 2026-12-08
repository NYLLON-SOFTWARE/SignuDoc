import { randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";

import { e2eSetupToken } from "../playwright.config";
import { E2E_PASSWORD, signInAsAdministrator } from "./support/admin-session";
import { extractLink, waitForEmail } from "./support/outbox";

async function registerAndSignIn(page: Page, name: string, email: string) {
  await page.goto("/signup");
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(
    page.getByText("Check your email to verify your sender account."),
  ).toBeVisible();

  const verification = await waitForEmail({
    template: "email_verification",
    to: email,
  });
  await page.goto(extractLink(verification.text, "/api/auth/verify-email"));
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test("a folder admin can invite a first-time member into their own folder", async ({
  browser,
  page: administrator,
}, testInfo) => {
  await administrator.goto("/login");
  let administratorEmail = "setup@example.com";
  if (new URL(administrator.url()).pathname === "/setup") {
    const setup = await administrator.request.post("/api/setup", {
      data: {
        email: administratorEmail,
        fullName: "Setup Administrator",
        organizationName: "Folder Invitation Test",
        password: E2E_PASSWORD,
        setupToken: e2eSetupToken,
        supportAddress: "support@example.com",
      },
    });
    expect(setup.status()).toBe(201);
  } else {
    administratorEmail = await signInAsAdministrator(administrator);
  }

  const suffix = randomUUID().slice(0, 8);
  const domain = administratorEmail.split("@")[1];
  const folderAdminEmail = `folder-admin-${suffix}@${domain}`;
  const inviteeEmail = `folder-invitee-${suffix}@${domain}`;
  const folderName = `Supplier documents ${suffix}`;
  const otherFolderName = `Other documents ${suffix}`;

  async function createFolder(name: string) {
    const response = await administrator.request.post(
      "/api/admin/teams?kind=folder",
      {
        data: { name },
      },
    );
    expect(response.status()).toBe(200);
    const { teams } = (await response.json()) as {
      teams: { id: string; name: string }[];
    };
    return teams.find((team) => team.name === name)!.id;
  }

  const folder = await createFolder(folderName);
  const otherFolder = await createFolder(otherFolderName);
  const manager = await browser.newContext({
    extraHTTPHeaders: { "x-forwarded-for": "198.51.100.91" },
  });
  const guest = await browser.newContext({
    extraHTTPHeaders: { "x-forwarded-for": "198.51.100.92" },
  });

  try {
    const managerPage = await manager.newPage();
    await registerAndSignIn(managerPage, "Folder Manager", folderAdminEmail);
    const members = `/api/admin/teams/${folder}/members`;
    const addManager = await administrator.request.post(
      `${members}?kind=folder`,
      {
        data: { email: folderAdminEmail },
      },
    );
    expect(addManager.status()).toBe(200);
    const addManagerResult = (await addManager.json()) as {
      teams: { id: string; members: { email: string; id: string }[] }[];
    };
    const managerId = addManagerResult.teams
      .find((team) => team.id === folder)!
      .members.find((person) => person.email === folderAdminEmail)!.id;
    const promote = await administrator.request.patch(
      `${members}/${managerId}?kind=folder`,
      {
        data: { role: "admin" },
      },
    );
    expect(promote.status()).toBe(200);

    expect(
      (
        await managerPage.request.post(
          `/api/admin/teams/${otherFolder}/invitations`,
          {
            data: { email: inviteeEmail },
          },
        )
      ).status(),
    ).toBe(403);

    await managerPage.goto("/settings");
    const emailInput = managerPage.getByRole("textbox", {
      name: `Email of someone to add or invite to ${folderName}`,
    });
    const send = async () => {
      await emailInput.fill(inviteeEmail);
      await managerPage
        .getByRole("button", { name: "Send invitation" })
        .click();
      await expect(
        managerPage
          .getByRole("status")
          .filter({ hasText: "Folder invitation sent." }),
      ).toBeVisible();
      return extractLink(
        (
          await waitForEmail({
            template: "folder_invitation",
            to: inviteeEmail,
          })
        ).text,
        "/folder-invitations/",
      );
    };

    const revokedLink = await send();
    await managerPage
      .getByRole("button", { name: `Revoke invitation to ${inviteeEmail}` })
      .click();
    await expect(
      managerPage.getByRole("list", { name: `Invitations to ${folderName}` }),
    ).toHaveCount(0);

    const invitationResponse = managerPage.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        response.url().includes(`/teams/${folder}/invitations`),
    );
    await send();
    const invitationResult = (await (await invitationResponse).json()) as {
      teams: { id: string; invitations?: { id: string }[] }[];
    };
    const invitationId = invitationResult.teams.find(
      (team) => team.id === folder,
    )!.invitations![0]!.id;
    const liveLink = new URL(
      `/folder-invitations/${invitationId}`,
      revokedLink,
    ).toString();

    await testInfo.attach("Pending folder invitation", {
      body: await managerPage
        .getByRole("listitem")
        .filter({ has: emailInput })
        .screenshot({ animations: "disabled" }),
      contentType: "image/png",
    });
    const invitee = await guest.newPage();
    await invitee.goto(liveLink);
    await expect(
      invitee.getByText(
        "Sign in with the email address that received the invitation",
        { exact: false },
      ),
    ).toBeVisible();
    await expect(invitee.getByText(folderName)).toHaveCount(0);

    await administrator.goto(liveLink);
    await expect(
      administrator.getByRole("button", { name: "Accept invitation" }),
    ).toHaveCount(0);
    await expect(administrator.getByText(folderName)).toHaveCount(0);

    await registerAndSignIn(invitee, "Invited Member", inviteeEmail);
    const nav = invitee.getByRole("navigation", {
      name: "Document views and folders",
    });
    await expect(nav.getByRole("link", { name: folderName })).toHaveCount(0);

    await invitee.goto(revokedLink);
    await expect(
      invitee.getByRole("button", { name: "Accept invitation" }),
    ).toHaveCount(0);

    await invitee.goto(liveLink);
    await expect(invitee.getByText(folderName)).toBeVisible();
    await testInfo.attach("Accept folder invitation", {
      body: await invitee
        .getByRole("main")
        .screenshot({ animations: "disabled" }),
      contentType: "image/png",
    });
    await invitee.getByRole("button", { name: "Accept invitation" }).click();
    await expect(invitee).toHaveURL(
      new RegExp(`/dashboard\\?folder=${folder}$`),
    );
    await expect(nav.getByRole("link", { name: folderName })).toBeVisible();
    await expect(nav.getByRole("link", { name: otherFolderName })).toHaveCount(
      0,
    );

    await invitee.goto(liveLink);
    await expect(
      invitee.getByRole("button", { name: "Accept invitation" }),
    ).toHaveCount(0);

    const listResponse = await administrator.request.get(
      "/api/admin/teams?kind=folder",
    );
    const updated = (await listResponse.json()) as typeof addManagerResult;
    const inviteeId = updated.teams
      .find((team) => team.id === folder)!
      .members.find((person) => person.email === inviteeEmail)!.id;
    const removed = await administrator.request.delete(
      `${members}/${inviteeId}?kind=folder`,
    );
    expect(removed.status()).toBe(200);

    const pending = await managerPage.request.post(
      `/api/admin/teams/${folder}/invitations`,
      {
        data: { email: inviteeEmail },
      },
    );
    expect(pending.status()).toBe(200);
    const pendingResult = (await pending.json()) as typeof invitationResult;
    const pendingId = pendingResult.teams.find((team) => team.id === folder)!
      .invitations![0]!.id;
    const pendingLink = new URL(
      `/folder-invitations/${pendingId}`,
      revokedLink,
    ).toString();
    await invitee.goto(pendingLink);
    await expect(
      invitee.getByRole("button", { name: "Accept invitation" }),
    ).toBeVisible();

    const demote = await administrator.request.patch(
      `${members}/${managerId}?kind=folder`,
      {
        data: { role: "member" },
      },
    );
    expect(demote.status()).toBe(200);
    await invitee.reload();
    await expect(
      invitee.getByRole("button", { name: "Accept invitation" }),
    ).toHaveCount(0);
  } finally {
    await Promise.all([manager.close(), guest.close()]);
  }
});
