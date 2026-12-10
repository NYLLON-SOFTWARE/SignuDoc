import { verifyJwsAccessToken } from "@better-auth/core/oauth2";

import type { ApiKeyPrincipal } from "../api-keys.ts";
import { getDb, queryOne } from "../db/connection.ts";
import { getSettings } from "../settings.ts";
import { needsTwoFactorSetup } from "../sign-in-security.ts";
import { mcpResourceUrl, oauthPrincipal } from "./mcp-oauth.ts";
import { getAuth } from "./server.ts";

export type McpOAuthServer = { issuer: string; resource: string };

export async function getMcpOAuthServer(): Promise<McpOAuthServer | null> {
  const { baseURL } = await getAuth().$context;
  const resource = baseURL ? mcpResourceUrl(baseURL) : null;

  return resource && baseURL ? { issuer: baseURL, resource } : null;
}

// Only verified admins, as for API keys.
export async function authenticateMcpAccessToken(
  token: string,
): Promise<ApiKeyPrincipal | null> {
  if (token.split(".").length !== 3) {
    return null;
  }

  const server = await getMcpOAuthServer();

  if (!server) {
    return null;
  }

  const auth = getAuth();
  let subject: string;
  let clientId: string;

  try {
    const payload = await verifyJwsAccessToken(token, {
      // Keys come from the DB, not HTTP: the public URL sits behind a Cloudflare challenge.
      jwksCacheKey: auth,
      jwksFetch: () => auth.api.getJwks(),
      verifyOptions: {
        audience: server.resource,
        issuer: server.issuer,
      },
    });

    if (typeof payload.sub !== "string" || typeof payload.azp !== "string") {
      return null;
    }

    subject = payload.sub;
    clientId = payload.azp;
  } catch {
    return null;
  }

  const row = await queryOne<{ clientId: string; clientName: string | null }>(
    getDb(),
    `
      SELECT "clientId", name AS "clientName"
      FROM "oauthClient"
      WHERE "clientId" = $1 AND disabled IS NOT TRUE
    `,
    [clientId],
  );
  const user = row ? await findApiUser(subject) : null;

  return row && user ? oauthPrincipal({ ...row, ...user }) : null;
}

// Same rule as authenticateApiKey, plus the install's two-step requirement:
// consent can be posted without passing the page that enforces it.
export async function findApiUser(
  userId: string,
): Promise<{ email: string; userId: string; userName: string } | null> {
  const row = await queryOne<{
    email: string;
    twoFactorEnabled: boolean;
    userId: string;
    userName: string;
  }>(
    getDb(),
    `
      SELECT u.id AS "userId", u.email, u.name AS "userName",
        u."twoFactorEnabled"
      FROM "user" u
      WHERE u.id = $1
        AND u.role = 'admin'
        AND u."emailVerified" = true
        AND NOT EXISTS (
          SELECT 1 FROM account_closure_requests r WHERE r.user_id = u.id
        )
    `,
    [userId],
  );

  if (
    !row ||
    (await needsTwoFactorSetup(await getSettings(), {
      id: row.userId,
      twoFactorEnabled: row.twoFactorEnabled,
    }))
  ) {
    return null;
  }

  return { email: row.email, userId: row.userId, userName: row.userName };
}
