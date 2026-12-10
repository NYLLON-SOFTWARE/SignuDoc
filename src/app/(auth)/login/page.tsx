import { LoginShell } from "@/components/auth/login-shell";
import { oauthContinueUrl } from "@/lib/auth/mcp-oauth";
import { redirectIfSignedIn } from "@/lib/auth/server";
import { readPasswordSignInPolicy, readSsoConfig } from "@/lib/auth/sso";

type LoginPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const query = searchParams ? await searchParams : {};
  const one = (value: string | string[] | undefined) =>
    typeof value === "string" ? value : undefined;
  const resolvedSearchParams = {
    error: one(query.error),
    token: one(query.token),
  };

  // A link from a password reset email is for this page whoever is signed
  // in, so it is shown as it is.
  if (!resolvedSearchParams.token && !resolvedSearchParams.error) {
    const search = new URLSearchParams();

    for (const [name, value] of Object.entries(query)) {
      for (const item of [value ?? []].flat()) {
        search.append(name, item);
      }
    }

    await redirectIfSignedIn(oauthContinueUrl(search.toString()) ?? undefined);
  }

  const error = resolvedSearchParams.error ?? null;
  const sso = readSsoConfig();
  const passwordPolicy = readPasswordSignInPolicy();

  return (
    <LoginShell
      passwordSignIn={
        passwordPolicy.enabled
          ? "on"
          : passwordPolicy.allowedEmails.length > 0
            ? "fallback"
            : "off"
      }
      resetError={error === "INVALID_TOKEN" ? error : null}
      resetToken={resolvedSearchParams.token ?? null}
      sso={sso ? { name: sso.name } : null}
      // Anything else is single sign-on coming back without a session.
      ssoError={error && error !== "INVALID_TOKEN" ? error.slice(0, 80) : null}
    />
  );
}
