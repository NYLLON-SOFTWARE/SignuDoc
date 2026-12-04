import {
  handleRemoveTeamMember,
  handleSetTeamMemberRole,
} from "@/lib/team-routes";

type TeamMemberRouteContext = {
  params: Promise<{
    id: string;
    userId: string;
  }>;
};

// Makes a member of the folder its folder admin, or a plain member again:
// { role: "admin" | "member" }. Administrators only: a folder admin cannot
// hand the role out or take it away, in their own folder or any other.
export async function PATCH(request: Request, context: TeamMemberRouteContext) {
  const { id, userId } = await context.params;

  return handleSetTeamMemberRole(request, id, userId);
}

// Takes someone out of the folder. An administrator, or a folder admin of
// this folder removing one of its plain members.
export async function DELETE(
  request: Request,
  context: TeamMemberRouteContext,
) {
  const { id, userId } = await context.params;

  return handleRemoveTeamMember(request, id, userId);
}
