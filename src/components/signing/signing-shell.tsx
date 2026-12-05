"use client";

import type {
  SigningPayload,
  SigningVerificationState,
} from "@/lib/schemas/signing";
import { EmbedParentMessage } from "./embed-parent-message";
import { SignerVerificationScreen } from "./signer-verification-screen";
import { SigningStateScreen } from "./signing-state-screen";
import {
  SigningLiveShell,
  type ProviderSignatureProblem,
} from "./signing-live-shell";

type SigningUnavailableState =
  "already-signed" | "completed" | "declined" | "error" | "expired" | "voided";

type SigningShellProps = {
  /**
   * Set on an embedded signing page: the site framing it, which is told
   * when the signer signs or declines, or why the page cannot be used.
   */
  embedOrigin?: string | null;
  initialState?: SigningUnavailableState;
  record?: SigningPayload;
  /** Set when the signer came back from a signing provider without signing. */
  signatureProblem?: ProviderSignatureProblem | null;
  token: string;
  verification?: SigningVerificationState;
};

const tokenStateCopy: Record<
  SigningUnavailableState,
  { description: string; title: string }
> = {
  error: {
    title: "Si è verificato un errore. Riprova.",
    description:
      "Al momento non è stato possibile caricare questo documento. Ricarica la pagina o chiedi al mittente un nuovo link di firma.",
  },
  expired: {
    title: "Questo link è scaduto",
    description: "Chiedi al mittente un nuovo link di firma.",
  },
  "already-signed": {
    title: "Hai già terminato",
    description:
      "Hai già firmato o approvato questo documento. Non devi fare altro.",
  },
  completed: {
    title: "Questa busta è stata completata",
    description: "Tutti hanno firmato questo documento. Non devi fare altro.",
  },
  voided: {
    title: "Questa busta è stata annullata",
    description:
      "Il mittente ha annullato questo documento. Non devi fare altro.",
  },
  declined: {
    title: "Questa busta è stata rifiutata",
    description:
      "Un firmatario ha rifiutato oppure un approvatore ha respinto questo documento. Non devi fare altro.",
  },
};

export function SigningShell({
  embedOrigin = null,
  initialState,
  record,
  signatureProblem,
  token,
  verification,
}: SigningShellProps) {
  if (record) {
    return (
      <SigningLiveShell
        embedOrigin={embedOrigin}
        record={record}
        signatureProblem={signatureProblem}
      />
    );
  }

  if (verification) {
    return <SignerVerificationScreen state={verification} token={token} />;
  }

  const state = initialState ?? "error";
  const tokenState = tokenStateCopy[state];

  return (
    <>
      {embedOrigin ? (
        <EmbedParentMessage
          message={{ state, type: "signudoc:error" }}
          origin={embedOrigin}
        />
      ) : null}
      <SigningStateScreen
        description={
          embedOrigin && state === "expired"
            ? "Richiedi un nuovo link di firma dall'app che stai usando."
            : tokenState.description
        }
        title={tokenState.title}
      />
    </>
  );
}
