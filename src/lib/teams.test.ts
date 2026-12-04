import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { systemAuditEventTypes } from "./services/system-audit.ts";
import {
  addTeamMemberSchema,
  mayUseTeamRoute,
  setTeamMemberRoleSchema,
  teamMemberRoles,
} from "./teams.ts";

// The parts of folder admins that need no database: what a role change may
// ask for, which callers a folders route lets in, and what the migration
// says. What a folder admin can and cannot do to a real folder is in
// folder-admins.dbtest.ts.

test("a member's role in a folder is member or admin, and nothing else", () => {
  assert.deepEqual([...teamMemberRoles].sort(), ["admin", "member"]);
  assert.deepEqual(setTeamMemberRoleSchema.parse({ role: "admin" }), {
    role: "admin",
  });
  assert.deepEqual(setTeamMemberRoleSchema.parse({ role: "member" }), {
    role: "member",
  });

  for (const input of [
    { role: "owner" },
    { role: "Admin" },
    { role: "" },
    { role: null },
    { role: ["admin"] },
    {},
    null,
    "admin",
  ]) {
    assert.equal(setTeamMemberRoleSchema.safeParse(input).success, false);
  }
});

test("adding a member takes an email address and no role", () => {
  // Whatever else is sent is dropped, so nobody is added as a folder admin.
  assert.deepEqual(
    addTeamMemberSchema.parse({ email: "ana@example.com", role: "admin" }),
    { email: "ana@example.com" },
  );
});

test("a folder admin is let into the membership routes and no other folders route", () => {
  const nobody = { administrator: false, folderAdmin: false };
  const folderAdmin = { administrator: false, folderAdmin: true };
  const administrator = { administrator: true, folderAdmin: false };

  assert.equal(mayUseTeamRoute("folder_manager", folderAdmin), true);
  assert.equal(mayUseTeamRoute("administrator", folderAdmin), false);
  assert.equal(mayUseTeamRoute("folder_manager", nobody), false);
  assert.equal(mayUseTeamRoute("administrator", nobody), false);
  assert.equal(mayUseTeamRoute("folder_manager", administrator), true);
  assert.equal(mayUseTeamRoute("administrator", administrator), true);
});

test("making and removing a folder admin are events of the install's audit trail", () => {
  for (const event of [
    "team_admin_added",
    "team_admin_removed",
    "team_member_added",
    "team_member_removed",
  ] as const) {
    assert.ok(systemAuditEventTypes.includes(event));
  }
});

test("the folder admin migration defaults to member and can be run again", async () => {
  const sql = (
    await readFile(
      new URL(
        "../../db/migrations/20261128100000_folder_admins.sql",
        import.meta.url,
      ),
      "utf8",
    )
  )
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join(" ")
    .replace(/\s+/g, " ");

  assert.match(
    sql,
    /add column if not exists role text not null default 'member'/,
  );
  assert.match(sql, /drop constraint if exists team_members_role_check/);
  assert.match(sql, /check \(role in \('member', 'admin'\)\)/);
  // Nothing in it makes anyone a folder admin.
  assert.doesNotMatch(sql, /update|insert/i);
});
