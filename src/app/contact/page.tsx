import type { Metadata } from "next";

import { ContactForm } from "@/components/contact/contact-form";
import { PublicDocumentShell } from "@/components/layout/public-document-shell";
import { requireHostedMode } from "@/lib/hosted-pages";

export const metadata: Metadata = {
  description:
    "Contatta SignuDoc per assistenza, domande sulla privacy, richieste sull'accessibilità o questioni legali.",
  title: "Contatti | SignuDoc",
};

export default async function ContactPage() {
  await requireHostedMode();

  return (
    <PublicDocumentShell
      description="Usa il modulo qui sotto per l'assistenza sul prodotto, richieste sulla privacy, adattamenti per l'accessibilità, comunicazioni legali o domande su un documento inviato tramite SignuDoc."
      lastUpdated="23 marzo 2026"
      title="Contatti"
    >
      <div className="mx-auto w-full max-w-[52rem]">
        <ContactForm />
      </div>
    </PublicDocumentShell>
  );
}
