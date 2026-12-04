import {
  folderInvitationId,
  revokeFolderInvitation,
} from "@/lib/folder-invitations";
import { handleFolderInvitationChange } from "@/lib/team-routes";
import { TeamError } from "@/lib/teams";

export async function DELETE(
  request: Request,
  context: RouteContext<"/api/admin/teams/[id]/invitations/[invitationId]">,
) {
  const { id, invitationId } = await context.params;

  return handleFolderInvitationChange(
    request,
    "folder_invitation_revoke_failure",
    async (actor) => {
      if (!folderInvitationId.safeParse(invitationId).success) {
        throw new TeamError("Folder invitation not found.", 404);
      }

      await revokeFolderInvitation(actor, id, invitationId);
    },
  );
}
