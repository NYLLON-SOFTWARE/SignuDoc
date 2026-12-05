"use client";

import { StatusPanel } from "@/components/shared/status-panel";

export default function CanvasError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <StatusPanel
        description="Si è verificato un errore durante l'apertura di questo documento. Riprova."
        footer={
          <button
            className="btn-quiet min-h-11 px-5"
            onClick={reset}
            type="button"
          >
            Ricarica l&apos;editor
          </button>
        }
        title="Non è stato possibile aprire questo documento."
        tone="error"
      />
    </div>
  );
}
