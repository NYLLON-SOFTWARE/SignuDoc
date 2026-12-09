import { redirect } from "next/navigation";

import { McpConsent } from "@/components/auth/mcp-consent";
import { isAdminUser } from "@/lib/auth/admin";
import { getAuthSession } from "@/lib/auth/server";
import { getDb, queryOne } from "@/lib/db/connection";
import { getSettings } from "@/lib/settings";
import { needsTwoFactorSetup } from "@/lib/sign-in-security";

type ConsentPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

// The query is the plugin-signed authorization request; it is posted back verbatim.
export default async function McpConsentPage({
  searchParams,
}: ConsentPageProps) {
  const query = await searchParams;
  const search = new URLSearchParams();

  for (const [name, value] of Object.entries(query)) {
    for (const item of [value ?? []].flat()) {
      search.append(name, item);
    }
  }

  const session = await getAuthSession();

  if (!session) {
    redirect(`/login?${search.toString()}`);
  }

  if (await needsTwoFactorSetup(await getSettings(), session.user)) {
    redirect("/two-step-setup");
  }

  const clientId = search.get("client_id") ?? "";
  const client = await queryOne<{ name: string | null; uri: string | null }>(
    getDb(),
    `SELECT name, uri FROM "oauthClient" WHERE "clientId" = $1`,
    [clientId],
  );

  return (
    <McpConsent
      allowed={await isAdminUser(session.user.id)}
      clientName={client?.name?.trim() || "An MCP client"}
      clientUri={client?.uri ?? null}
      email={session.user.email}
    />
  );
}
