import { inviteFolderMember } from "@/lib/folder-invitations";
import { createEmailService } from "@/lib/services/email";
import { withUserEmailLegalFooter } from "@/lib/services/email-legal-footer";
import { requireConfigValue } from "@/lib/services/service-config";
import { getBranding } from "@/lib/settings";
import { handleFolderInvitationChange } from "@/lib/team-routes";
import { TeamError } from "@/lib/teams";
import { getEnv } from "@/lib/utils/env";
import { escapeHtml } from "@/lib/utils/html";

export async function POST(
  request: Request,
  context: RouteContext<"/api/admin/teams/[id]/invitations">,
) {
  const { id } = await context.params;

  return handleFolderInvitationChange(
    request,
    "folder_invitation_send_failure",
    async (actor, body) => {
      const appUrl = requireConfigValue("app", "APP_URL", getEnv().appUrl);
      const emailService = createEmailService();
      const branding = await getBranding();
      const invitation = await inviteFolderMember(actor, id, await body());
      const url = new URL(`/folder-invitations/${invitation.id}`, appUrl);
      const instructions =
        "Sign in with the email address that received this invitation, then accept it within seven days.";
      const message = withUserEmailLegalFooter(
        {
          htmlBody: `<p>You’ve been invited to join an agreement folder.</p><p>${instructions}</p><p><a href="${escapeHtml(url.toString())}">Open folder invitation</a></p>`,
          textBody: `You’ve been invited to join an agreement folder.\n\n${instructions}\n\n${url}`,
        },
        branding,
      );

      try {
        await emailService.send({
          ...message,
          to: invitation.email,
          subject: `You’re invited to join a folder on ${branding.productName}`,
          template: "folder_invitation",
        });
      } catch (error) {
        console.error("[folders] Could not send invitation email:", error);
        throw new TeamError(
          "The invitation was saved, but the email could not be sent. Check email settings and send it again.",
          502,
          "folder_invitation_delivery_failed",
        );
      }
    },
    true,
  );
}
