"use client";

import { useState } from "react";

import { useBranding } from "@/components/layout/branding-provider";
import { ShellButton } from "@/components/shared/form-shell";

// Only admins may use the API, so others can only decline.
export function McpConsent({
  allowed,
  clientName,
  clientUri,
  email,
}: {
  allowed: boolean;
  clientName: string;
  clientUri: string | null;
  email: string;
}) {
  const { productName } = useBranding();
  const [answering, setAnswering] = useState<"allow" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function answer(accept: boolean) {
    setAnswering(accept ? "allow" : "deny");
    setError(null);

    try {
      const response = await fetch("/api/auth/oauth2/consent", {
        body: JSON.stringify({
          accept,
          oauth_query: window.location.search.slice(1),
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      const payload = (await response.json().catch(() => null)) as {
        url?: string;
      } | null;

      if (!response.ok || !payload?.url) {
        setError(
          "This request has expired or is not valid. Start connecting again from the assistant.",
        );
        setAnswering(null);
        return;
      }

      window.location.assign(payload.url);
    } catch {
      setError("Something went wrong. Please try again.");
      setAnswering(null);
    }
  }

  return (
    <div className="w-full max-w-[560px] space-y-5">
      <section className="panel space-y-4 p-8 sm:p-10">
        <p className="section-eyebrow">Connect an assistant</p>
        <h1 className="text-[clamp(1.625rem,4vw,2.125rem)] font-extrabold leading-[1.1] tracking-[-0.03em] text-(--fg)">
          Allow {clientName} to use {productName}?
        </h1>
        {clientUri ? (
          <p className="text-sm text-(--secondary)">{clientUri}</p>
        ) : null}
        {allowed ? (
          <p className="text-sm leading-6 text-(--secondary)">
            It will act as {email}: upload PDFs, prepare, send, remind and void
            envelopes, delete drafts, and download signed documents.
          </p>
        ) : (
          <p className="text-sm leading-6 text-(--secondary)">
            Only administrators can connect assistants to {productName}. You are
            signed in as {email}.
          </p>
        )}
        {error ? (
          <p className="text-sm text-(--danger)" role="alert">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-3 pt-2">
          {allowed ? (
            <ShellButton
              disabled={answering !== null}
              loading={answering === "allow"}
              onClick={() => void answer(true)}
            >
              Allow
            </ShellButton>
          ) : null}
          <ShellButton
            disabled={answering !== null}
            loading={answering === "deny"}
            onClick={() => void answer(false)}
            variant={allowed ? "ghost" : "primary"}
          >
            {allowed ? "Deny" : "Go back"}
          </ShellButton>
        </div>
      </section>
    </div>
  );
}
