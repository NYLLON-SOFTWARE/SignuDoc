import { headers } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { ShellButton } from "@/components/shared/form-shell";
import { getAuthSession } from "@/lib/auth/server";
import {
  acceptFolderInvitation,
  findFolderInvitation,
  folderInvitationId,
} from "@/lib/folder-invitations";
import { getRequestClient } from "@/lib/security/request";
import { getSettings } from "@/lib/settings";
import { needsTwoFactorSetup } from "@/lib/sign-in-security";

export default async function FolderInvitationPage({
  params,
}: PageProps<"/folder-invitations/[id]">) {
  const { id } = await params;
  if (!folderInvitationId.safeParse(id).success) {
    notFound();
  }

  async function accept() {
    "use server";

    const session = await getAuthSession();
    if (!session) {
      redirect("/login");
    }
    const settings = await getSettings();
    if (await needsTwoFactorSetup(settings, session.user)) {
      redirect("/two-step-setup");
    }

    const folderId = session.user.emailVerified
      ? await acceptFolderInvitation(id, {
          ...getRequestClient(await headers()),
          userId: session.user.id,
          email: session.user.email,
        })
      : null;

    if (!folderId) {
      redirect(`/folder-invitations/${id}`);
    }

    redirect(`/dashboard?folder=${encodeURIComponent(folderId)}`);
  }

  const [session, settings] = await Promise.all([
    getAuthSession(),
    getSettings(),
  ]);
  if (session && (await needsTwoFactorSetup(settings, session.user))) {
    redirect("/two-step-setup");
  }

  const invitation = session?.user.emailVerified
    ? await findFolderInvitation(id, {
        email: session.user.email,
        userId: session.user.id,
      })
    : null;

  return (
    <section className="well w-full max-w-lg space-y-4 p-6">
      <h1 className="text-xl font-bold">Folder invitation</h1>
      {invitation ? (
        <>
          <p>
            Join {invitation.folderName} as {session?.user.email}.
          </p>
          <form action={accept}>
            <ShellButton type="submit">Accept invitation</ShellButton>
          </form>
        </>
      ) : session ? (
        <p>
          This invitation is unavailable for your account. Sign in with the
          verified email address that received it, or ask your administrator for
          a new invitation.
        </p>
      ) : (
        <>
          <p>
            Sign in with the email address that received the invitation, then
            reopen this link to accept it.
          </p>
          <div className="flex flex-wrap gap-3">
            <ShellButton href="/login">Sign in</ShellButton>
            {settings.signupMode !== "closed" ? (
              <Link className="btn-quiet" href="/signup">
                Create an account
              </Link>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}
