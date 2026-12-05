import type { Metadata } from "next";

import { PublicDocumentShell } from "@/components/layout/public-document-shell";
import { VerifyForm } from "@/components/verify/verify-form";

export const metadata: Metadata = {
  description:
    "Verifica che un PDF firmato o un certificato di controllo sia esattamente il file prodotto da questo sito.",
  title: "Verifica un documento",
};

export default function VerifyPage() {
  return (
    <PublicDocumentShell
      description="Verifica che un PDF firmato o un certificato di controllo sia esattamente il file prodotto da questo sito al termine della firma. Qualsiasi modifica al file, anche minima, produce un'impronta diversa."
      title="Verifica un documento"
    >
      <div className="mx-auto w-full max-w-[52rem] space-y-8">
        <VerifyForm />
        <section className="space-y-3">
          <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
            Controllare il sigillo in un lettore PDF
          </h2>
          <p>
            Anche i documenti completati e i certificati riportano un sigillo
            digitale. Apri il file in Adobe Acrobat Reader o in un altro lettore
            PDF e guarda il pannello delle firme. Il lettore indica se il
            documento è stato modificato dopo la sigillatura. A meno che
            l&apos;organizzazione non abbia installato un certificato di
            un&apos;autorità di certificazione, il lettore indicherà anche che
            l&apos;identità del firmatario è sconosciuta: è normale e non
            influisce sul controllo delle modifiche.
          </p>
        </section>
      </div>
    </PublicDocumentShell>
  );
}
