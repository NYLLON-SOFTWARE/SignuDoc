import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { handleIncomingLinkRequest } from "@/lib/incoming-link-handler";
import { issueIncomingSigningLink } from "@/lib/incoming-signing";
import { applyRateLimit } from "@/lib/security/route-controls";

type IncomingLinkRouteContext = {
  params: Promise<{ signerId: string }>;
};

// A signed-in person opens a signing link for a document waiting on them.
// See src/lib/incoming-link-handler.ts.
export async function POST(
  request: Request,
  context: IncomingLinkRouteContext,
) {
  const { signerId } = await context.params;

  return handleIncomingLinkRequest(request, signerId, {
    applyRateLimit,
    issueLink: (input) => issueIncomingSigningLink(input),
    requireSession: requireVerifiedSenderSession,
  });
}
