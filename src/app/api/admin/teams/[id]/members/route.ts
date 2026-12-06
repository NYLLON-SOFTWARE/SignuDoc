import { handleAddTeamMember } from "@/lib/team-routes";

type TeamMembersRouteContext = {
  params: Promise<{
    id: string;
  }>;
};

// Puts someone in the folder as a plain member: { email }. An administrator
// adds any account. A folder admin of this folder adds someone who already
// signs in and is in another folder.
export async function POST(request: Request, context: TeamMembersRouteContext) {
  const { id } = await context.params;

  return handleAddTeamMember(request, id);
}
