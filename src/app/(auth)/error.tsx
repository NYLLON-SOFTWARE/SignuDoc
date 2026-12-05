"use client";

import { StatusPanel } from "@/components/shared/status-panel";

export default function AuthError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="w-full max-w-[520px]">
      <StatusPanel
        description="Si è verificato un errore imprevisto in questa pagina. Riprova."
        footer={
          <button
            className="btn-quiet min-h-11 px-5"
            onClick={reset}
            type="button"
          >
            Riprova
          </button>
        }
        title="Si è verificato un errore."
        tone="error"
      />
    </div>
  );
}
