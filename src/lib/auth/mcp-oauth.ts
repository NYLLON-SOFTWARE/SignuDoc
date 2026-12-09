import type { ApiKeyPrincipal } from "../api-keys.ts";

// OAuth tokens act as the approving person with write-key access; Better Auth's oauth-provider does the protocol.

export const MCP_PATH = "/api/mcp";
export const MCP_LOGIN_PATH = "/login";
export const MCP_CONSENT_PATH = "/oauth/consent";
export const PROTECTED_RESOURCE_METADATA_PATH =
  "/.well-known/oauth-protected-resource";

export const OAUTH_PRINCIPAL_PREFIX = "oauth:";

// MCP resources must be HTTPS (HTTP only on loopback), else OAuth is off.
export function mcpResourceUrl(baseURL: string): string | null {
  let url: URL;

  try {
    url = new URL(baseURL);
  } catch {
    return null;
  }

  const loopback =
    url.hostname === "localhost" ||
    url.hostname === "127.0.0.1" ||
    url.hostname === "[::1]";

  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) {
    return null;
  }

  return `${url.origin}${MCP_PATH}`;
}

export function protectedResourceMetadataUrl(resource: string): string {
  const url = new URL(resource);

  return `${url.origin}${PROTECTED_RESOURCE_METADATA_PATH}${url.pathname}`;
}

export function protectedResourceMetadata(resource: string, issuer: string) {
  return {
    authorization_servers: [issuer],
    bearer_methods_supported: ["header"],
    resource,
    resource_name: "SignuDoc",
  };
}

// Added by the plugin when redirecting to sign-in; not part of the original request.
const SIGNED_QUERY_PARAMS = ["sig", "exp", "ba_iat", "ba_pl", "ba_param"];

// Safe without verifying sig: /oauth2/authorize re-validates client and redirect_uri.
export function oauthContinueUrl(search: string): string | null {
  const params = new URLSearchParams(search);

  if (!params.has("sig") || !params.get("client_id")) {
    return null;
  }

  for (const name of SIGNED_QUERY_PARAMS) {
    params.delete(name);
  }

  const prompts = (params.get("prompt") ?? "")
    .split(" ")
    .filter((prompt) => prompt && prompt !== "login");

  if (prompts.length > 0) {
    params.set("prompt", prompts.join(" "));
  } else {
    params.delete("prompt");
  }

  return `/api/auth/oauth2/authorize?${params.toString()}`;
}

export function oauthPrincipal(row: {
  clientId: string;
  clientName: string | null;
  email: string;
  userId: string;
  userName: string;
}): ApiKeyPrincipal {
  return {
    apiKey: {
      // Per client and person: keys rate limits and idempotency.
      id: `${OAUTH_PRINCIPAL_PREFIX}${row.clientId}:${row.userId}`,
      name: row.clientName?.trim() || "MCP client",
      scope: "write",
    },
    user: { email: row.email, id: row.userId, name: row.userName },
  };
}
