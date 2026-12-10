import { apiError } from "@/lib/api/http";
import { MCP_PATH, protectedResourceMetadata } from "@/lib/auth/mcp-oauth";
import { getMcpOAuthServer } from "@/lib/auth/mcp-token";

// RFC 9728; the path form is what /api/mcp's 401 names.
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ path?: string[] }> },
) {
  const { path = [] } = await params;
  const server = await getMcpOAuthServer();

  if (!server || (path.length > 0 && `/${path.join("/")}` !== MCP_PATH)) {
    return apiError(404, "not_found", "Not found.");
  }

  return Response.json(
    protectedResourceMetadata(server.resource, server.issuer),
    {
      headers: {
        "access-control-allow-origin": "*",
        "cache-control": "public, max-age=3600",
      },
    },
  );
}
