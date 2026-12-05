import type { Metadata } from "next";

import { LegalInlineText } from "@/components/layout/legal-inline-text";
import { PublicDocumentShell } from "@/components/layout/public-document-shell";
import { requireHostedMode } from "@/lib/hosted-pages";
import { buildLegalContactParts } from "@/lib/legal";
import { findPublicSupportAddress } from "@/lib/public-contact";

export const metadata: Metadata = {
  description:
    "Leggi la dichiarazione di accessibilità di SignuDoc, le funzionalità di accessibilità attuali, i limiti noti e come richiedere assistenza.",
  title: "Dichiarazione di accessibilità | SignuDoc",
};

export default async function AccessibilityPage() {
  await requireHostedMode();

  const supportAddress = await findPublicSupportAddress();

  return (
    <PublicDocumentShell
      description="SignuDoc si impegna a migliorare l'accessibilità per le persone con disabilità. Questa dichiarazione descrive ciò che è attualmente supportato, i limiti noti del nostro prodotto in fase di lancio e come richiedere assistenza o adattamenti."
      lastUpdated="25 marzo 2026"
      title="Dichiarazione di accessibilità"
    >
      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          Il nostro impegno
        </h2>
        <p>
          Vogliamo che SignuDoc sia utilizzabile dal maggior numero possibile di
          persone, comprese quelle che si affidano alla navigazione da tastiera,
          a lettori di schermo, allo zoom o ad altre tecnologie assistive.
          Seguiamo le buone pratiche di accessibilità e consideriamo le
          segnalazioni sull&apos;accessibilità una priorità del prodotto.
        </p>
        <p>
          SignuDoc è ancora un prodotto in fase di lancio e alcune parti
          dell&apos;esperienza sono più accessibili di altre. Questa
          dichiarazione intende descrivere con franchezza lo stato attuale del
          prodotto e l&apos;aiuto disponibile in questo momento.
        </p>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          Cosa funziona meglio oggi
        </h2>
        <ul className="list-disc space-y-2 pl-6">
          <li>
            Creazione dell&apos;account, accesso, pagina dei documenti,
            impostazioni e la maggior parte dei moduli non basati su canvas
            utilizzano controlli semantici e sono pensati per essere navigabili
            da tastiera.
          </li>
          <li>
            L&apos;esperienza di firma utilizza campi di input e pulsanti HTML
            raggiungibili da tastiera, sovrapposti all&apos;anteprima del PDF, e
            include un riepilogo laterale dei campi assegnati.
          </li>
          <li>
            Messaggi di stato, pulsanti ed etichette dei moduli sono progettati
            per fornire testo significativo alle tecnologie assistive.
          </li>
        </ul>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          Limiti noti
        </h2>
        <ul className="list-disc space-y-2 pl-6">
          <li>
            L&apos;anteprima del PDF viene visualizzata su un canvas e pertanto
            non costituisce una rappresentazione pienamente semantica del
            documento di origine per i lettori di schermo.
          </li>
          <li>
            La preparazione dei documenti da parte del mittente si basa
            attualmente in larga misura sul trascinamento e sul posizionamento
            dei campi con il puntatore, che non è ancora un flusso di lavoro
            pienamente accessibile per gli utenti non vedenti o per alcuni
            utenti che usano solo la tastiera.
          </li>
          <li>
            Alcuni PDF caricati possono contenere immagini scansionate, layout
            complessi o problemi di accessibilità di terze parti che SignuDoc
            non è in grado di correggere completamente al momento della
            visualizzazione.
          </li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          Assistenza alternativa
        </h2>
        <p>
          <LegalInlineText
            parts={buildLegalContactParts(
              "accessibility_assistance",
              supportAddress,
            )}
          />{" "}
          Indicaci quale parte del flusso di lavoro stai cercando di completare,
          quale tecnologia assistiva utilizzi (se ti va di condividerlo) e quale
          tipo di adattamento ti sarebbe utile.
        </p>
        <p>
          A seconda della situazione, potremmo offrirti assistenza manuale, un
          canale di comunicazione alternativo o un altro modo supportato per
          completare il flusso di lavoro.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          Standard e lavori in corso
        </h2>
        <p>
          Utilizziamo le WCAG 2.2 livello AA come riferimento pratico nella
          pianificazione dei miglioramenti, ma non affermiamo che ogni parte di
          SignuDoc sia oggi pienamente conforme.
        </p>
        <p>
          Nel breve termine ci concentreremo sul miglioramento
          dell&apos;accessibilità dell&apos;esperienza PDF basata su canvas, sul
          rafforzamento della gestione del focus nelle finestre modali, sulla
          riduzione delle interazioni possibili solo con il puntatore e
          sull&apos;ampliamento continuo delle alternative utilizzabili da
          tastiera.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          Segnalazioni
        </h2>
        <p>
          <LegalInlineText
            parts={buildLegalContactParts(
              "accessibility_feedback",
              supportAddress,
            )}
          />
        </p>
      </section>
    </PublicDocumentShell>
  );
}
