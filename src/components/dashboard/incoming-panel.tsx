"use client";

import { useState, useSyncExternalStore } from "react";

import { cn } from "@/lib/cn";
import { describeDueSoon } from "@/lib/incoming-due";
import type { IncomingDocument } from "@/lib/incoming-signing";
import { ShellButton } from "@/components/shared/form-shell";

const dateFormatter = new Intl.DateTimeFormat("en-US", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
  year: "numeric",
});

function formatDay(seconds: number): string {
  return dateFormatter.format(new Date(seconds * 1000));
}

const dateTimeFormatter = new Intl.DateTimeFormat("en-US", {
  day: "numeric",
  hour: "2-digit",
  hour12: false,
  minute: "2-digit",
  month: "short",
  timeZone: "UTC",
  year: "numeric",
});

const subscribeNever = () => () => undefined;
/** The time in whole minutes, so the value holds still between reads. */
const readMinute = () => Math.floor(Date.now() / 60_000) * 60;
const readNothing = () => null;

/** "1 earlier signer", "2 earlier signers". */
function describeWaiting(count: number): string {
  return count > 0
    ? `Waiting for ${String(count)} earlier ${count === 1 ? "signer" : "signers"}`
    : "Waiting for its turn";
}

export function IncomingPanel({
  documents,
  truncated = false,
}: {
  documents: readonly IncomingDocument[];
  /** More were waiting than the list holds. */
  truncated?: boolean;
}) {
  if (documents.length === 0) {
    return (
      <section
        className="panel px-6 py-14 text-center sm:py-20"
        data-animate="enter"
        data-animate-delay="1"
      >
        <h2 className="text-2xl font-extrabold tracking-[-0.03em] text-(--fg)">
          Nothing needs your action
        </h2>
        <p className="mt-2 text-[0.9375rem] leading-6 text-(--secondary)">
          Documents sent to you to sign or approve will appear here.
        </p>
      </section>
    );
  }

  return (
    <section data-animate="enter" data-animate-delay="1">
      <ul className="space-y-3">
        {documents.map((document) => (
          <li key={document.signerId}>
            <IncomingRow document={document} />
          </li>
        ))}
      </ul>
      {truncated ? (
        <p className="mt-3 text-[0.8125rem] text-(--secondary)" role="status">
          Showing the first {documents.length} documents. More are waiting for
          you but are not listed here; use the links in your emails for the
          rest.
        </p>
      ) : null}
    </section>
  );
}

function IncomingRow({ document }: { document: IncomingDocument }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const approver = document.role === "approver";
  const waiting = document.state === "waiting";
  // Null while rendering on the server, so it and the browser never disagree.
  const now = useSyncExternalStore(subscribeNever, readMinute, readNothing);

  const dueSoon =
    waiting || now === null ? null : describeDueSoon(document.expiresAt, now);
  const approvals = document.approvals;

  async function open() {
    setBusy(true);
    setError(null);

    try {
      const response = await fetch(
        `/api/incoming/${encodeURIComponent(document.signerId)}/link`,
        { method: "POST" },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        path?: string;
      } | null;

      if (response.ok && payload?.path?.startsWith("/sign/")) {
        window.location.assign(payload.path);
        return;
      }

      setError(payload?.error ?? "We couldn't open this document.");
    } catch {
      setError("We couldn't open this document. Please try again.");
    }

    setBusy(false);
  }

  return (
    <div
      className={cn(
        "panel flex flex-col gap-3 rounded-[1.25rem] p-4 sm:flex-row sm:items-center sm:justify-between",
        waiting && "opacity-60",
      )}
    >
      <div className="min-w-0 space-y-1">
        <p
          className="truncate text-[0.9375rem] font-bold text-(--fg)"
          role="heading"
          aria-level={2}
        >
          {document.title}
        </p>
        <p className="truncate text-[0.8125rem] text-(--secondary)">
          <span className="sr-only">Sent by </span>
          {document.senderLabel}
          {document.sharesEmail ? ` · for ${document.signerName}` : ""}
        </p>
        <p className="text-[0.8125rem] text-(--tertiary)">
          {waiting
            ? describeWaiting(document.earlierSigners)
            : document.receivedAt !== null
              ? `Received ${formatDay(document.receivedAt)}`
              : "Ready"}
          {document.expiresAt !== null
            ? ` · Due ${formatDay(document.expiresAt)}`
            : ""}
        </p>
        {dueSoon ? (
          <p>
            <span
              className={cn(
                "inline-block rounded-full px-2 py-0.5 text-[0.75rem] font-bold",
                dueSoon.urgent
                  ? "bg-(--danger)/10 text-(--danger)"
                  : "bg-(--fg)/10 text-(--secondary)",
              )}
            >
              {dueSoon.label}
            </span>
          </p>
        ) : null}
        {approvals.length > 0 ? (
          <details className="text-[0.8125rem] text-(--secondary)">
            <summary className="cursor-pointer font-semibold">
              {approvals.length === 1
                ? "Approved by 1 person"
                : `Approved by ${String(approvals.length)} people`}
            </summary>
            <ul className="mt-1 space-y-0.5">
              {approvals.map((approval, index) => (
                <li key={`${approval.name}-${String(index)}`}>
                  {approval.name} ·{" "}
                  {approval.role === "approver" ? "approved" : "signed"}
                  {approval.signedAt !== null
                    ? ` ${dateTimeFormatter.format(new Date(approval.signedAt * 1000))} UTC`
                    : ""}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        {error ? (
          <p
            className="text-[0.8125rem] font-semibold text-(--danger)"
            role="alert"
          >
            {error}
          </p>
        ) : null}
      </div>
      {waiting ? null : (
        <div className="flex flex-col gap-1 sm:items-end">
          <ShellButton loading={busy} onClick={() => void open()}>
            {approver ? "Review and approve" : "Sign now"}
          </ShellButton>
          <p className="max-w-56 text-[0.75rem] leading-4 text-(--tertiary) sm:text-right">
            Opening here replaces the link in your invitation email.
          </p>
        </div>
      )}
    </div>
  );
}
