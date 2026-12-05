"use client";

import { useState } from "react";

// Part 11 mode. Administrators only. The install's audit trail is in the
// security panel.

const GENERIC_ERROR_MESSAGE = "Si è verificato un errore. Riprova.";

export function Part11Panel({ initialEnabled }: { initialEnabled: boolean }) {
  const enabled = initialEnabled;
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  async function changeMode(next: boolean) {
    setIsSaving(true);
    setError(null);

    try {
      const response = await fetch("/api/admin/part11", {
        body: JSON.stringify({ enabled: next }),
        headers: { "content-type": "application/json" },
        method: "PUT",
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        part11Mode?: boolean;
      } | null;

      if (!response.ok || typeof payload?.part11Mode !== "boolean") {
        setError(payload?.error ?? GENERIC_ERROR_MESSAGE);
        return;
      }

      // The People list and the retention field depend on the mode.
      window.location.reload();
    } catch {
      setError(GENERIC_ERROR_MESSAGE);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="space-y-5 border-t border-(--border) pt-8" id="part11">
      <div className="space-y-2">
        <h3 className="text-lg font-extrabold tracking-[-0.02em] text-(--fg)">
          Modalità FDA 21 CFR Part 11
        </h3>
        <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
          Per i documenti regolamentati. Quando è attiva, le buste vengono
          inviate solo a persone con un account qui, la cui identità è stata
          confermata da un amministratore in Persone. Ogni firmatario inserisce
          indirizzo email e password per aprire il documento e di nuovo per
          firmare, e conferma il significato della firma, che viene stampato
          accanto a essa con il suo nome e l&apos;ora. Cinque password errate
          bloccano l&apos;account per la firma e avvisano via email gli
          amministratori. Le buste completate non vengono mai eliminate dal
          periodo di conservazione o da una richiesta sui dati, e per annullare
          una busta serve un motivo.
        </p>
        <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
          Attivarla non rende da sola conforme questo sito. La tua
          organizzazione deve comunque convalidare il sistema, redigere e
          seguire le proprie procedure, formare il personale e certificare le
          proprie firme elettroniche presso la FDA.
        </p>
      </div>

      {error ? (
        <div className="notice notice-danger" role="alert">
          {error}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <span className={`pill ${enabled ? "pill-success" : "pill-neutral"}`}>
          {enabled ? "Attiva" : "Disattivata"}
        </span>
        <button
          className={enabled ? "btn-quiet btn-quiet-danger" : "btn-quiet"}
          disabled={isSaving}
          onClick={() => void changeMode(!enabled)}
          type="button"
        >
          {isSaving
            ? "Salvataggio..."
            : enabled
              ? "Disattiva la modalità Part 11"
              : "Attiva la modalità Part 11"}
        </button>
      </div>
    </div>
  );
}
