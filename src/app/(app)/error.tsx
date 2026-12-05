"use client";

import { StatusPanel } from "@/components/shared/status-panel";

export default function AppError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <StatusPanel
      description="Si è verificato un errore durante il caricamento della pagina. Riprova."
      footer={
        <button
          className="btn-quiet min-h-11 px-5"
          onClick={reset}
          type="button"
        >
          Riprova
        </button>
      }
      title="Non è stato possibile caricare questa pagina."
      tone="error"
    />
  );
}
