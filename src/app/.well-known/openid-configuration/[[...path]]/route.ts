import { oauthProviderOpenIdConfigMetadata } from "@better-auth/oauth-provider";

import { apiError } from "@/lib/api/http";
import { getAuth } from "@/lib/auth/server";
import { getMcpOAuthServer } from "@/lib/auth/mcp-token";

// RFC 8414 path-suffixed location for the issuer at /api/auth.
export async function GET(
  request: Request,
  { params }: { params: Promise<{ path?: string[] }> },
) {
  const { path = [] } = await params;
  const server = await getMcpOAuthServer();

  if (
    !server ||
    (path.length > 0 &&
      `/${path.join("/")}` !== new URL(server.issuer).pathname)
  ) {
    return apiError(404, "not_found", "Not found.");
  }

  return oauthProviderOpenIdConfigMetadata(getAuth(), {
    headers: { "access-control-allow-origin": "*" },
  })(request);
}
