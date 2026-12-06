import { OrganizationSettings } from "@/components/settings/organization-settings";
import { TeamsPanel } from "@/components/settings/teams-panel";
import { SettingsShell } from "@/components/settings/settings-shell";
import { UpdatesPanel } from "@/components/settings/updates-panel";
import { isAdminUser } from "@/lib/auth/admin";
import { accountClosureBlock } from "@/lib/account";
import { getAuthSession } from "@/lib/auth/server";
import { readSsoConfig } from "@/lib/auth/sso";
import { toOrganizationSettingsView } from "@/lib/organization-settings";
import {
  getSettings,
  readStoredSettings,
  resolveSettings,
} from "@/lib/settings";
import { userHasPassword, usesTwoFactor } from "@/lib/sign-in-security";
import { isFolderAdminUser } from "@/lib/teams";
import { getUpdateStatus } from "@/lib/software-update";

export default async function SettingsPage() {
  const session = await getAuthSession();
  const [isAdmin, settings, closureBlockedReason, hasPassword] =
    await Promise.all([
      session ? isAdminUser(session.user.id) : false,
      getSettings(),
      session ? accountClosureBlock(session.user).catch(() => null) : null,
      session ? userHasPassword(session.user.id) : false,
    ]);
  const sso = readSsoConfig();
  const isFolderAdmin =
    session && !isAdmin && !settings.hosted
      ? await isFolderAdminUser(session.user.id)
      : false;

  return (
    <div className="space-y-8">
      <SettingsShell
        closureBlockedReason={closureBlockedReason}
        initialProfile={{
          email: session?.user.email ?? "",
          fullName: session?.user.name ?? "",
        }}
        twoFactor={{
          enabled: session ? usesTwoFactor(session.user) : false,
          hasPassword,
          required: settings.requireTwoFactor,
          ssoProviderName: sso?.name ?? null,
        }}
      />
      {isAdmin ? (
        <OrganizationSettings
          // Read fresh, not from the short-lived cache, so the form never
          // shows a value that was just replaced.
          initialSettings={toOrganizationSettingsView(
            resolveSettings(await readStoredSettings()),
          )}
        />
      ) : null}
      {isFolderAdmin ? (
        <section
          className="panel scroll-mt-6 space-y-4 p-6 sm:p-8"
          data-animate="enter"
          data-animate-delay="2"
          id="folders"
        >
          <p className="section-eyebrow">Folder admin</p>
          <TeamsPanel kind="folder" initialManageAll={false} />
        </section>
      ) : null}
      {isAdmin ? <UpdatesPanel initialStatus={getUpdateStatus(null)} /> : null}
    </div>
  );
}
