import { randomUUID } from "node:crypto";

import { type Browser, expect, type Page, test } from "@playwright/test";

import { e2eSetupToken } from "../playwright.config";
import { E2E_PASSWORD, signInAsAdministrator } from "./support/admin-session";
import { extractLink, waitForEmail } from "./support/outbox";

type FoldersAnswer = {
  manageAll: boolean;
  teams: Array<{
    id: string;
    name: string;
    members: Array<{ email: string; id: string; role: string }>;
  }>;
};

/** Signs up, confirms the address and signs in, from an address of its own. */
async function signUp(browser: Browser, name: string, ipAddress: string) {
  const context = await browser.newContext({
    extraHTTPHeaders: { "x-forwarded-for": ipAddress },
  });
  const page = await context.newPage();
  const email = `${name.toLowerCase().replace(/\W+/g, "-")}-${randomUUID().slice(0, 8)}@example.com`;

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
  await expect(page).toHaveURL(/\/dashboard/);

  return { context, email, page };
}

const teamsRoute = "/api/admin/teams";
const folderRoute = (suffix = "") => `${teamsRoute}${suffix}?kind=folder`;

async function createFolder(page: Page, name: string) {
  const response = await page.request.post(folderRoute(), { data: { name } });
  expect(response.status()).toBe(200);
  const answer = (await response.json()) as FoldersAnswer;
  const folder = answer.teams.find((item) => item.name === name);
  if (!folder) {
    throw new Error(`Created folder ${name} not found`);
  }
  return folder.id;
}

function memberIdOf(answer: FoldersAnswer, folderId: string, email: string) {
  return answer.teams
    .find((folder) => folder.id === folderId)
    ?.members.find((member) => member.email === email)?.id;
}

async function statusOf(
  page: Page,
  method: "delete" | "get" | "patch" | "post" | "put",
  path: string,
  data?: unknown,
) {
  const response = await page.request[method](
    path,
    data === undefined ? {} : { data },
  );

  return response.status();
}

test("a folder admin manages the members of their own folder and nothing else", async ({
  browser,
  page,
}) => {
  await page.goto("/login");

  if (new URL(page.url()).pathname === "/setup") {
    const setup = await page.request.post("/api/setup", {
      data: {
        email: "folder-admin@example.com",
        fullName: "Folder Administrator",
        organizationName: "Folder Access Test",
        password: E2E_PASSWORD,
        setupToken: e2eSetupToken,
        supportAddress: "support@example.com",
      },
    });
    expect(setup.status()).toBe(201);
    await page.goto("/dashboard");
  } else {
    await signInAsAdministrator(page);
  }

  const clientFolder = await createFolder(page, "Client Contracts");
  const teamFolder = await createFolder(page, "Team Contracts");
  const otherFolder = await createFolder(page, "Vendor Agreements");
  const members = `/${clientFolder}/members`;

  const lead = await signUp(browser, "Client Lead", "198.51.100.91");
  const colleague = await signUp(browser, "New Colleague", "198.51.100.92");

  try {
    // The administrator puts the lead in Client Contracts and makes them
    // its folder admin.
    const added = await page.request.post(folderRoute(members), {
      data: { email: lead.email },
    });
    expect(added.status()).toBe(200);

    const leadId = memberIdOf(
      (await added.json()) as FoldersAnswer,
      clientFolder,
      lead.email,
    );
    expect(leadId).toBeTruthy();

    // Until then they are a plain member, and the folders routes are closed.
    expect(await statusOf(lead.page, "get", folderRoute())).toBe(403);
    expect(
      await statusOf(lead.page, "post", folderRoute(members), {
        email: colleague.email,
      }),
    ).toBe(403);

    const promoted = await page.request.patch(
      folderRoute(`${members}/${leadId}`),
      {
        data: { role: "admin" },
      },
    );
    expect(promoted.status()).toBe(200);

    const afterPromotion = (await promoted.json()) as FoldersAnswer;

    expect(afterPromotion.manageAll).toBe(true);
    expect(
      afterPromotion.teams
        .find((folder) => folder.id === clientFolder)
        ?.members.find((member) => member.id === leadId)?.role,
    ).toBe("admin");

    // What the folder admin is told about: their folder and no other.
    const own = await lead.page.request.get(folderRoute());
    expect(own.status()).toBe(200);

    const ownAnswer = (await own.json()) as FoldersAnswer;

    expect(ownAnswer.manageAll).toBe(false);
    expect(ownAnswer.teams.map((folder) => folder.id)).toEqual([clientFolder]);

    // The colleague is in no folder yet. The refusal is the same as for an unknown account.
    const notYet = await lead.page.request.post(folderRoute(members), {
      data: { email: colleague.email },
    });
    const nobody = await lead.page.request.post(folderRoute(members), {
      data: { email: `nobody-${randomUUID().slice(0, 8)}@example.com` },
    });

    expect(notYet.status()).toBe(404);
    expect(nobody.status()).toBe(404);
    expect(await notYet.json()).toEqual(await nobody.json());

    // Once an administrator has put them in a folder, the folder admin can
    // bring them into theirs: as a plain member, whatever the body asks.
    expect(
      await statusOf(page, "post", folderRoute(`/${teamFolder}/members`), {
        email: colleague.email,
      }),
    ).toBe(200);

    const addedByLead = await lead.page.request.post(folderRoute(members), {
      data: { email: colleague.email, role: "admin" },
    });
    expect(addedByLead.status()).toBe(200);
    expect(
      ((await addedByLead.json()) as FoldersAnswer).teams
        .find((folder) => folder.id === clientFolder)
        ?.members.find((member) => member.email === colleague.email)?.role,
    ).toBe("member");

    const colleagueId = memberIdOf(
      (await addedByLead.json()) as FoldersAnswer,
      clientFolder,
      colleague.email,
    );
    expect(colleagueId).toBeTruthy();

    // The regular Teams API remains restricted to install administrators.
    expect(await statusOf(lead.page, "get", teamsRoute)).toBe(403);

    // Everything else is refused.
    for (const [method, path, data] of [
      // Another folder's members.
      [
        "post",
        folderRoute(`/${otherFolder}/members`),
        { email: colleague.email },
      ],
      ["delete", folderRoute(`/${otherFolder}/members/${colleagueId}`)],
      // Folder admins, their own folder's included.
      ["patch", folderRoute(`${members}/${colleagueId}`), { role: "admin" }],
      ["patch", folderRoute(`${members}/${leadId}`), { role: "member" }],
      ["delete", folderRoute(`${members}/${leadId}`)],
      // The folders themselves.
      ["post", folderRoute(), { name: "Rogue folder" }],
      ["patch", folderRoute(`/${clientFolder}`), { name: "Renamed" }],
      ["delete", folderRoute(`/${clientFolder}`)],
      // Accounts, roles and the rest of the administrator's settings.
      ["get", "/api/admin/people"],
      ["patch", `/api/admin/people/${leadId}`, { role: "admin" }],
      ["put", "/api/admin/settings", {}],
      ["get", "/api/admin/audit"],
    ] as const) {
      expect(
        await statusOf(lead.page, method, path, data),
        `${method} ${path}`,
      ).toBe(403);
    }

    // Settings shows them their folder, its members, and no more.
    await lead.page.goto("/settings");

    const folders = lead.page.getByRole("list", {
      exact: true,
      name: "Folders",
    });

    await expect(folders.getByText("Client Contracts")).toBeVisible();
    await expect(folders.getByText("Vendor Agreements")).toHaveCount(0);
    await expect(folders.getByText("Team Contracts")).toHaveCount(0);
    await expect(
      folders.getByText("Folder admin", { exact: true }),
    ).toHaveCount(1);
    for (const name of [
      "Add folder",
      "Rename",
      "Delete",
      /Make .* folder admin/,
      /Remove .* as folder admin/,
      `Remove ${lead.email} from Client Contracts`,
    ]) {
      await expect(
        lead.page.getByRole("button", { exact: true, name }),
      ).toHaveCount(0);
    }
    await expect(
      lead.page.getByRole("heading", { name: "Organization" }),
    ).toHaveCount(0);

    // The colleague sees the folder, and none of this.
    await colleague.page.goto("/settings");
    await expect(
      colleague.page.getByRole("list", { exact: true, name: "Folders" }),
    ).toHaveCount(0);
    expect(await statusOf(colleague.page, "get", folderRoute())).toBe(403);
    expect(
      await statusOf(
        colleague.page,
        "delete",
        folderRoute(`${members}/${leadId}`),
      ),
    ).toBe(403);

    // The folder admin removes the member they added.
    await lead.page
      .getByRole("button", {
        name: `Remove ${colleague.email} from Client Contracts`,
      })
      .click();
    await expect(folders.getByText(colleague.email)).toHaveCount(0);

    // The administrator sees the badge and takes the role away.
    await page.goto("/settings");

    const clientMembers = page.getByRole("list", {
      name: "Members of Client Contracts",
    });

    await expect(
      clientMembers.getByText("Folder admin", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", {
        name: `Remove ${lead.email} as folder admin of Client Contracts`,
      })
      .click();
    await expect(
      page.getByRole("button", {
        name: `Make ${lead.email} folder admin of Client Contracts`,
      }),
    ).toBeVisible();
    await expect(
      clientMembers.getByText("Folder admin", { exact: true }),
    ).toHaveCount(0);

    // From then on the folder admin's session can do none of it.
    expect(await statusOf(lead.page, "get", folderRoute())).toBe(403);
    expect(
      await statusOf(lead.page, "post", folderRoute(members), {
        email: colleague.email,
      }),
    ).toBe(403);
    await lead.page.goto("/settings");
    await expect(
      lead.page.getByRole("list", { exact: true, name: "Folders" }),
    ).toHaveCount(0);

    expect(
      await statusOf(page, "delete", folderRoute(`${members}/${leadId}`)),
    ).toBe(200);
  } finally {
    await lead.context.close();
    await colleague.context.close();
    for (const id of [clientFolder, teamFolder, otherFolder]) {
      expect(await statusOf(page, "delete", folderRoute(`/${id}`))).toBe(200);
    }
  }
});
