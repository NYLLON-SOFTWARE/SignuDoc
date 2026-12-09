import assert from "node:assert/strict";
import test from "node:test";

import {
  mcpResourceUrl,
  oauthContinueUrl,
  protectedResourceMetadataUrl,
} from "./mcp-oauth.ts";

test("the MCP resource is offered over HTTPS, or HTTP on this machine", () => {
  assert.equal(
    mcpResourceUrl("https://sign.example.com/x"),
    "https://sign.example.com/api/mcp",
  );
  assert.equal(
    mcpResourceUrl("http://localhost:3000"),
    "http://localhost:3000/api/mcp",
  );
  assert.equal(mcpResourceUrl("http://sign.lan:3000"), null);
  assert.equal(mcpResourceUrl("not a url"), null);
  assert.equal(
    protectedResourceMetadataUrl("https://sign.example.com/api/mcp"),
    "https://sign.example.com/.well-known/oauth-protected-resource/api/mcp",
  );
});

test("sign-in goes back to the authorization request without its signature", () => {
  const url = oauthContinueUrl(
    "?client_id=abc&redirect_uri=http%3A%2F%2F127.0.0.1%2Fcb&prompt=login+consent&sig=s&exp=1&ba_iat=2&ba_param=client_id",
  );

  assert.ok(url?.startsWith("/api/auth/oauth2/authorize?"));
  assert.ok(url);
  const params = new URLSearchParams(url.split("?")[1]);

  assert.equal(params.get("client_id"), "abc");
  assert.equal(params.get("redirect_uri"), "http://127.0.0.1/cb");
  assert.equal(params.get("prompt"), "consent");
  for (const name of ["sig", "exp", "ba_iat", "ba_param"]) {
    assert.equal(params.has(name), false);
  }

  assert.equal(oauthContinueUrl("?client_id=abc"), null);
  assert.equal(oauthContinueUrl("?token=reset"), null);
  assert.equal(
    new URLSearchParams(
      oauthContinueUrl("?client_id=a&sig=s&prompt=login")?.split("?")[1],
    ).has("prompt"),
    false,
  );
});
