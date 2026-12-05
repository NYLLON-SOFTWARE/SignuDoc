"use client";

import { useState } from "react";

import { ShellButton } from "@/components/shared/form-shell";

// Ends every session this account has, on every device, this one included.
export function SessionsPanel() {
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signOutEverywhere() {
    setIsBusy(true);
    setError(null);

    try {
      const response = await fetch("/api/auth/revoke-sessions", {
        body: "{}",
        headers: { "content-type": "application/json" },
        method: "POST",
      });

      if (!response.ok) {
        setError("Si è verificato un errore. Riprova.");
        return;
      }

      window.location.assign("/login");
    } catch {
      setError("Si è verificato un errore. Riprova.");
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <div className="panel p-6 sm:p-8">
      <div className="space-y-5">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          Dispositivi connessi
        </h2>
        <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
          Se hai effettuato l&apos;accesso da un computer non tuo o hai perso un
          dispositivo, esci ovunque. Ogni browser connesso al tuo account,
          compreso questo, dovrà accedere di nuovo.
        </p>
        {error ? (
          <p className="notice notice-danger" role="alert">
            {error}
          </p>
        ) : null}
        <ShellButton
          className="w-fit"
          loading={isBusy}
          onClick={() => void signOutEverywhere()}
          variant="secondary"
        >
          {isBusy ? "Disconnessione..." : "Esci ovunque"}
        </ShellButton>
      </div>
    </div>
  );
}
