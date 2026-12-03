"use client";

import { useEffect, useState, type FormEvent } from "react";

import { ShellButton } from "@/components/shared/form-shell";
import type { Team, TeamMember } from "@/lib/teams";

// Teams, in Settings. Administrators only. People on a team see the
// envelopes their teammates send, and can download them once finished;
// only the sender changes an envelope. See src/lib/envelope-access.ts.

const GENERIC_ERROR_MESSAGE = "Something went wrong. Please try again.";

type TeamsResponse = {
  error?: string;
  manageAll?: boolean;
  teams?: Team[];
} | null;

export function TeamsPanel({
  kind = "team",
  initialManageAll = true,
}: {
  kind?: "team" | "folder";
  initialManageAll?: boolean;
}) {
  const isFolder = kind === "folder";
  const groupName = isFolder ? "Folder" : "Team";
  const groupPlural = isFolder ? "Folders" : "Teams";
  const query = isFolder ? "?kind=folder" : "";
  const [teams, setTeams] = useState<Team[] | null>(null);
  const [manageAll, setManageAll] = useState(initialManageAll);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [newName, setNewName] = useState("");
  const [memberEmails, setMemberEmails] = useState<Record<string, string>>({});
  // Until the first list arrives, no change is sent: its answer could land
  // before the list and then be overwritten by it, hiding the change.
  const loading = teams === null && error === null;

  useEffect(() => {
    const controller = new AbortController();

    fetch(`/api/admin/teams${query}`, { signal: controller.signal })
      .then(async (response) => {
        const payload = (await response
          .json()
          .catch(() => null)) as TeamsResponse;

        if (!response.ok || !payload?.teams) {
          setError(payload?.error ?? GENERIC_ERROR_MESSAGE);
          return;
        }

        setTeams(payload.teams);
        setManageAll(payload.manageAll ?? true);
      })
      .catch((loadError: unknown) => {
        if (!(
          loadError instanceof DOMException && loadError.name === "AbortError"
        )) {
          setError(GENERIC_ERROR_MESSAGE);
        }
      });

    return () => controller.abort();
  }, [query]);

  /** Sends one change, and shows the list as it stands after it. */
  async function change(
    path: string,
    method: "DELETE" | "PATCH" | "POST",
    body?: unknown,
  ): Promise<boolean> {
    if (pending || loading) {
      return false;
    }

    setPending(true);
    setError(null);
    setNotice(null);

    try {
      const response = await fetch(`${path}${query}`, {
        ...(body === undefined
          ? {}
          : {
              body: JSON.stringify(body),
              headers: { "content-type": "application/json" },
            }),
        method,
      });
      const payload = (await response
        .json()
        .catch(() => null)) as TeamsResponse;

      if (payload?.teams) {
        setTeams(payload.teams);
        setManageAll(payload.manageAll ?? true);
      }
      if (!response.ok || !payload?.teams) {
        setError(payload?.error ?? GENERIC_ERROR_MESSAGE);
        return false;
      }
      return true;
    } catch {
      setError(GENERIC_ERROR_MESSAGE);
      return false;
    } finally {
      setPending(false);
    }
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (
      await change("/api/admin/teams", "POST", {
        name: newName,
      })
    ) {
      setNewName("");
    }
  }

  async function handleAddMember(
    event: FormEvent<HTMLFormElement>,
    team: Team,
  ) {
    event.preventDefault();

    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const invite = isFolder && submitter?.getAttribute("value") === "invite";
    const action = invite ? "invitations" : "members";
    const email = memberEmails[team.id] ?? "";

    if (
      await change(
        `/api/admin/teams/${encodeURIComponent(team.id)}/${action}`,
        "POST",
        { email },
      )
    ) {
      if (invite) {
        setNotice("Folder invitation sent.");
      }
      setMemberEmails((current) => ({ ...current, [team.id]: "" }));
    }
  }

  async function handleRename(team: Team) {
    const name = window.prompt(`New name for the ${kind}`, team.name);

    if (name === null || name.trim() === team.name) {
      return;
    }

    await change(`/api/admin/teams/${encodeURIComponent(team.id)}`, "PATCH", {
      name,
    });
  }

  async function handleDelete(team: Team) {
    if (
      !window.confirm(
        isFolder
          ? `Delete the folder "${team.name}"? Only empty folders can be deleted.`
          : `Delete the team "${team.name}"? Its members keep their envelopes, but stop seeing each other's.`,
      )
    ) {
      return;
    }

    await change(`/api/admin/teams/${encodeURIComponent(team.id)}`, "DELETE");
  }

  function handleRole(team: Team, member: TeamMember) {
    return change(
      `/api/admin/teams/${encodeURIComponent(team.id)}/members/${encodeURIComponent(member.id)}`,
      "PATCH",
      { role: member.role === "admin" ? "member" : "admin" },
    );
  }

  return (
    <div
      className={
        manageAll ? "space-y-5 border-t border-(--border) pt-8" : "space-y-5"
      }
    >
      <div className="space-y-2">
        <h3 className="text-lg font-extrabold tracking-[-0.02em] text-(--fg)">
          {groupPlural}
        </h3>
        <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
          {isFolder
            ? "People with access to a folder can see its sent envelopes. Drafts stay private to their sender. Folder admins can add verified members of other folders or send an invitation by email."
            : "People on a team can see the unfiled envelopes their teammates send. Only the sender can change, remind or void an envelope, and drafts stay private."}
        </p>
      </div>

      {error ? (
        <div className="notice notice-danger" role="alert">
          {error}
        </div>
      ) : null}

      {notice ? (
        <p className="text-sm text-(--secondary)" role="status">
          {notice}
        </p>
      ) : null}

      {manageAll ? (
        <form
          className="well grid gap-3 p-4 sm:grid-cols-[1fr_auto] sm:items-end"
          onSubmit={handleCreate}
        >
          <label className="grid gap-1.5">
            <span className="text-[0.8125rem] font-semibold text-(--secondary)">
              {groupName} name
            </span>
            <input
              className="field-input"
              disabled={pending || loading}
              maxLength={80}
              onChange={(event) => setNewName(event.target.value)}
              placeholder={isFolder ? "Vendor agreements" : "Sales"}
              type="text"
              value={newName}
            />
          </label>
          <ShellButton
            disabled={pending || loading || newName.trim().length === 0}
            type="submit"
          >
            Add {kind}
          </ShellButton>
        </form>
      ) : null}

      {teams === null && !error ? (
        <p className="text-sm text-(--secondary)">
          Loading {groupPlural.toLowerCase()}...
        </p>
      ) : null}

      {teams && teams.length === 0 ? (
        <p className="text-sm text-(--secondary)">
          No {groupPlural.toLowerCase()} yet.
        </p>
      ) : null}

      {teams && teams.length > 0 ? (
        <ul aria-label={groupPlural} className="space-y-3">
          {teams.map((team) => (
            <li className="well space-y-3 p-4" key={team.id}>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <p className="truncate text-[0.9375rem] font-bold text-(--fg)">
                    {team.name}
                  </p>
                </div>
                {manageAll ? (
                  <div className="flex flex-wrap gap-2">
                    <button
                      className="btn-quiet"
                      disabled={pending}
                      onClick={() => void handleRename(team)}
                      type="button"
                    >
                      Rename
                    </button>
                    <button
                      className="btn-quiet btn-quiet-danger"
                      disabled={pending}
                      onClick={() => void handleDelete(team)}
                      type="button"
                    >
                      Delete
                    </button>
                  </div>
                ) : null}
              </div>

              {team.members.length > 0 ? (
                <ul
                  aria-label={`Members of ${team.name}`}
                  className="space-y-2"
                >
                  {team.members.map((member) => (
                    <li
                      className="flex flex-col gap-2 rounded-xl bg-white px-3 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                      key={member.id}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="min-w-0 truncate text-sm text-(--fg)">
                          {member.name}{" "}
                          <span className="text-(--secondary)">
                            {member.email}
                          </span>
                        </span>
                        {isFolder && member.role === "admin" ? (
                          <span className="pill pill-accent shrink-0">
                            Folder admin
                          </span>
                        ) : null}
                      </span>
                      <span className="flex shrink-0 flex-wrap gap-2">
                        {isFolder && manageAll ? (
                          <button
                            aria-label={
                              member.role === "admin"
                                ? `Remove ${member.email} as folder admin of ${team.name}`
                                : `Make ${member.email} folder admin of ${team.name}`
                            }
                            className="btn-quiet"
                            disabled={pending}
                            onClick={() => void handleRole(team, member)}
                            type="button"
                          >
                            {member.role === "admin"
                              ? "Remove folder admin"
                              : "Make folder admin"}
                          </button>
                        ) : null}
                        {/* Taking a folder admin out of the folder is an
                            administrator's to do. */}
                        {manageAll || member.role !== "admin" ? (
                          <button
                            aria-label={`Remove ${member.email} from ${team.name}`}
                            className="btn-quiet btn-quiet-danger"
                            disabled={pending}
                            onClick={() =>
                              void change(
                                `/api/admin/teams/${encodeURIComponent(team.id)}/members/${encodeURIComponent(member.id)}`,
                                "DELETE",
                              )
                            }
                            type="button"
                          >
                            Remove
                          </button>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-(--secondary)">No members yet.</p>
              )}

              {team.invitations?.length ? (
                <ul
                  aria-label={`Invitations to ${team.name}`}
                  className="space-y-2"
                >
                  {team.invitations.map((invite) => (
                    <li
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white px-3 py-2"
                      key={invite.id}
                    >
                      <span className="min-w-0 break-all text-sm">
                        {invite.email}{" "}
                        <span className="text-(--secondary)">
                          {invite.expired ? "(expired)" : "(invited)"}
                        </span>
                      </span>
                      <div className="flex gap-2">
                        <button
                          aria-label={`Resend invitation to ${invite.email}`}
                          className="btn-quiet"
                          disabled={pending}
                          onClick={async () => {
                            if (
                              await change(
                                `/api/admin/teams/${encodeURIComponent(team.id)}/invitations`,
                                "POST",
                                { email: invite.email },
                              )
                            ) {
                              setNotice("Folder invitation sent.");
                            }
                          }}
                          type="button"
                        >
                          Resend
                        </button>
                        <button
                          aria-label={`Revoke invitation to ${invite.email}`}
                          className="btn-quiet btn-quiet-danger"
                          disabled={pending}
                          onClick={() =>
                            void change(
                              `/api/admin/teams/${encodeURIComponent(team.id)}/invitations/${encodeURIComponent(invite.id)}`,
                              "DELETE",
                            )
                          }
                          type="button"
                        >
                          Revoke
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}

              <form
                className="flex flex-col gap-2 sm:flex-row"
                onSubmit={(event) => void handleAddMember(event, team)}
              >
                <input
                  aria-label={`Email of someone to ${isFolder ? "add or invite to" : "add to"} ${team.name}`}
                  className="field-input sm:max-w-xs"
                  disabled={pending}
                  onChange={(event) =>
                    setMemberEmails((current) => ({
                      ...current,
                      [team.id]: event.target.value,
                    }))
                  }
                  placeholder="name@example.com"
                  type="email"
                  value={memberEmails[team.id] ?? ""}
                />
                <button
                  className="btn-quiet"
                  disabled={
                    pending || (memberEmails[team.id] ?? "").trim() === ""
                  }
                  type="submit"
                >
                  Add member
                </button>
                {isFolder ? (
                  <button
                    className="btn-quiet"
                    disabled={
                      pending || (memberEmails[team.id] ?? "").trim() === ""
                    }
                    type="submit"
                    value="invite"
                  >
                    Send invitation
                  </button>
                ) : null}
              </form>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
