"use client";

import { useState } from "react";

import { FieldShell, ShellButton } from "@/components/shared/form-shell";

// Answers a signer who asks what is stored about them, or for it to be
// erased. Administrators only.

type ErasureResult = {
  deletedEnvelopes: number;
  deletedWebhookDeliveries?: number;
  removedFromDrafts: number;
  keptPart11?: { id: string; title: string }[];
  skippedInProgress: { id: string; title: string }[];
};

export function SignerDataPanel() {
  const [email, setEmail] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [isErasing, setIsErasing] = useState(false);
  const [message, setMessage] = useState<{
    text: string;
    tone: "error" | "success";
  } | null>(null);
  const trimmed = email.trim();
  const exportHref = `/api/admin/signer-data?email=${encodeURIComponent(trimmed)}`;

  async function erase() {
    setIsErasing(true);
    setMessage(null);

    try {
      const response = await fetch("/api/admin/signer-data", {
        body: JSON.stringify({ confirmation, email: trimmed }),
        headers: { "content-type": "application/json" },
        method: "DELETE",
      });
      const payload = (await response.json().catch(() => null)) as
        (ErasureResult & { error?: string }) | null;

      if (!response.ok || !payload) {
        setMessage({
          text: payload?.error ?? "Impossibile completare la richiesta.",
          tone: "error",
        });
        return;
      }

      const webhookDeliveries = payload.deletedWebhookDeliveries
        ? payload.deletedWebhookDeliveries === 1
          ? " Eliminata 1 consegna webhook archiviata."
          : ` Eliminate ${String(payload.deletedWebhookDeliveries)} consegne webhook archiviate.`
        : "";
      const skipped = payload.skippedInProgress.length
        ? ` Buste ancora in attesa di firma lasciate invariate: ${String(payload.skippedInProgress.length)}. Annullale prima, poi ripeti la cancellazione.`
        : "";
      const kept = payload.keptPart11?.length
        ? ` Documenti Part 11 conservati: ${String(payload.keptPart11.length)}. Si eliminano solo manualmente, quando le norme applicabili lo consentono.`
        : "";

      setMessage({
        text: `Buste completate eliminate: ${String(payload.deletedEnvelopes)}. Bozze da cui è stato rimosso il firmatario: ${String(payload.removedFromDrafts)}.${webhookDeliveries}${skipped}${kept}`,
        tone: "success",
      });
      setConfirmation("");
    } catch {
      setMessage({
        text: "Impossibile completare la richiesta.",
        tone: "error",
      });
    } finally {
      setIsErasing(false);
    }
  }

  return (
    <div className="space-y-5 border-t border-(--border) pt-8">
      <div className="space-y-2">
        <h3 className="text-lg font-extrabold tracking-[-0.02em] text-(--fg)">
          Richieste sui dati dei firmatari
        </h3>
        <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
          Quando un firmatario chiede quali dati conservi su di lui, scaricali
          qui. Quando ne chiede la cancellazione, puoi eliminare ogni busta
          completata che ha firmato, con i relativi file, il registro di
          controllo e le consegne webhook archiviate. Spesso i documenti firmati
          vanno conservati: cancellali solo se nessuna legge o controversia
          aperta li richiede.
        </p>
      </div>
      <div className="grid max-w-xl gap-4">
        <FieldShell
          label="Email del firmatario"
          name="signer-data-email"
          onChange={(event) => setEmail(event.target.value)}
          placeholder="jane@company.com"
          readOnly={false}
          type="email"
          value={email}
        />
        <a
          aria-disabled={trimmed.length === 0}
          className={`btn-quiet min-h-12 w-fit px-5 text-sm ${
            trimmed.length === 0 ? "pointer-events-none" : ""
          }`}
          download
          href={exportHref}
        >
          Scarica i suoi dati (JSON)
        </a>
        <FieldShell
          helper="Digita di nuovo l'email per confermare la cancellazione. L'operazione è irreversibile."
          label="Conferma cancellazione"
          name="signer-data-confirm"
          onChange={(event) => setConfirmation(event.target.value)}
          readOnly={false}
          value={confirmation}
        />
        <ShellButton
          className="w-fit border-[rgba(180,35,24,0.35)] text-(--danger) hover:border-(--danger) hover:bg-(--danger-soft) hover:text-(--danger)"
          disabled={
            trimmed.length === 0 ||
            confirmation.trim().toLowerCase() !== trimmed.toLowerCase()
          }
          loading={isErasing}
          onClick={erase}
          variant="secondary"
        >
          Cancella i dati di questo firmatario
        </ShellButton>
        {message ? (
          <p
            className={`notice ${
              message.tone === "error" ? "notice-danger" : "notice-success"
            }`}
            role={message.tone === "error" ? "alert" : "status"}
          >
            {message.text}
          </p>
        ) : null}
      </div>
    </div>
  );
}
