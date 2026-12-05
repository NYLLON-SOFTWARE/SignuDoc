import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";

import { PublicDocumentShell } from "@/components/layout/public-document-shell";
import { STALE_DRAFT_RETENTION_DAYS } from "@/lib/retention";
import { ServiceConfigurationError } from "@/lib/services/service-config";
import {
  getSettings,
  resolveSettings,
  type ResolvedSettings,
} from "@/lib/settings";
import { resolveSignerPrivacyPage } from "@/lib/signer-privacy";
import { isHostedMode } from "@/lib/utils/env";

export const metadata: Metadata = {
  description:
    "Come vengono utilizzate le tue informazioni quando firmi un documento qui.",
  title: "Informativa sulla privacy per i firmatari",
};

async function loadSignerPrivacySettings(): Promise<ResolvedSettings> {
  try {
    return await getSettings();
  } catch (error) {
    if (error instanceof ServiceConfigurationError) {
      return resolveSettings(null);
    }

    throw error;
  }
}

// A GDPR Article 13 notice for signers, built from the install's settings.
// Shown in the footer when the organization has not linked its own privacy
// policy. The organization remains the controller and should check it.
export default async function SignerPrivacyPage() {
  await connection();

  if (isHostedMode()) {
    redirect("/privacy");
  }

  const settings = await loadSignerPrivacySettings();
  const resolved = resolveSignerPrivacyPage(settings);

  if (resolved.kind === "redirect") {
    redirect(resolved.destination);
  }

  const { notice } = resolved;

  return (
    <PublicDocumentShell
      description={notice.description}
      lastUpdated="2026-11-13"
      title="Informativa sulla privacy per i firmatari"
    >
      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          Chi è responsabile
        </h2>
        <p>
          {notice.organizationSubject} è responsabile delle tue informazioni (il
          &ldquo;titolare del trattamento&rdquo;).{" "}
          {notice.contact ? (
            <>
              Puoi contattarlo all&apos;indirizzo{" "}
              <a className="underline" href={notice.contact.href}>
                {notice.contact.address}
              </a>
              .
            </>
          ) : (
            "Puoi contattarlo tramite la persona che ti ha inviato il documento."
          )}
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          Quali dati vengono raccolti
        </h2>
        <ul className="list-disc space-y-2 pl-6">
          <li>Il tuo nome e indirizzo email, forniti dal mittente.</li>
          <li>
            Ciò che inserisci: la tua firma o le tue iniziali (digitate o
            disegnate), date, testi e caselle di controllo, oppure il motivo del
            rifiuto.
          </li>
          <li>
            Prove della firma: quando hai aperto il documento, hai dato il
            consenso e hai firmato, il tuo indirizzo IP, la descrizione che il
            tuo browser fornisce di sé e le verifiche che hai superato (ad
            esempio un codice ricevuto via email).
          </li>
          <li>
            La registrazione delle email che ti sono state inviate riguardo al
            documento.
          </li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          Perché e su quale base giuridica
        </h2>
        <p>
          Per consentirti di esaminare e firmare il documento, consegnarne le
          copie e conservare la prova di chi ha firmato cosa e quando. La base
          giuridica è l&apos;esecuzione di misure precontrattuali o di un
          contratto di cui sei parte (articolo 6, paragrafo 1, lettera b), del
          GDPR), il legittimo interesse dell&apos;organizzazione a poter
          dimostrare l&apos;accordo (articolo 6, paragrafo 1, lettera f)) ed
          eventuali obblighi di legge di conservazione dei documenti (articolo
          6, paragrafo 1, lettera c)).
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          Chi altro tratta i dati
        </h2>
        <p>{notice.processors}</p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          Per quanto tempo vengono conservati
        </h2>
        <p>
          {notice.retention} Le bozze non inviate vengono eliminate dopo{" "}
          {String(STALE_DRAFT_RETENTION_DAYS)} giorni senza modifiche.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          I tuoi diritti
        </h2>
        <p>{notice.rights}</p>
      </section>
    </PublicDocumentShell>
  );
}
