import type { Metadata } from "next";

import { LegalInlineText } from "@/components/layout/legal-inline-text";
import { PublicDocumentShell } from "@/components/layout/public-document-shell";
import { requireHostedMode } from "@/lib/hosted-pages";
import { buildLegalContactParts } from "@/lib/legal";
import { findPublicSupportAddress } from "@/lib/public-contact";

export const metadata: Metadata = {
  description:
    "Scopri come SignuDoc raccoglie, utilizza, condivide, conserva e protegge le informazioni per il suo servizio pubblico di firma elettronica destinato agli Stati Uniti.",
  title: "Informativa sulla privacy | SignuDoc",
};

export default async function PrivacyPage() {
  await requireHostedMode();

  const privacyAddress = await findPublicSupportAddress();

  return (
    <PublicDocumentShell
      description="La presente Informativa sulla privacy descrive le categorie di informazioni che SignuDoc raccoglie, come utilizziamo e condividiamo tali informazioni, i diritti a disposizione degli utenti e come contattarci per richieste relative alla privacy."
      lastUpdated="25 marzo 2026"
      title="Informativa sulla privacy"
    >
      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          1. Ambito e struttura del servizio
        </h2>
        <p>
          SignuDoc è un servizio di firma elettronica orientato agli Stati
          Uniti, pensato per normali accordi commerciali e flussi di lavoro
          commerciali analoghi. La presente Informativa sulla privacy si applica
          ai titolari di account, ai firmatari, ai visitatori del sito web e
          alle persone che contattano l&apos;assistenza e che interagiscono con
          SignuDoc.
        </p>
        <p>
          SignuDoc non è destinato a flussi di informativa ai consumatori
          richiesti per legge che necessitano di una procedura separata di
          consenso del consumatore ai sensi dell&apos;E-SIGN Act. Se un mittente
          utilizza SignuDoc al di fuori di tale ambito, resta responsabile di
          verificare che il flusso di lavoro sia legalmente appropriato.
        </p>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          2. Informazioni che raccogliamo
        </h2>
        <p>Possiamo raccogliere le seguenti categorie di informazioni:</p>
        <ul className="list-disc space-y-2 pl-6">
          <li>
            <strong>Informazioni sull&apos;account</strong>, come nome,
            indirizzo email, credenziali della password, stato di verifica
            dell&apos;email, dati di sessione e aggiornamenti del profilo.
          </li>
          <li>
            <strong>Dati dei documenti e dei flussi di lavoro</strong>, come PDF
            caricati, titoli dei documenti, numero di pagine, campi posizionati,
            ordine di instradamento dei firmatari, stato delle buste e relativi
            metadati.
          </li>
          <li>
            <strong>Dati dei firmatari e delle firme</strong>, come nomi e
            indirizzi email dei firmatari, firme digitate, immagini di firme
            disegnate, date, testi inseriti, selezioni delle caselle di
            controllo e motivi di rifiuto.
          </li>
          <li>
            <strong>Dati di controllo e di sicurezza</strong>, come indirizzo
            IP, informazioni sul browser o sul dispositivo, marche temporali,
            identificativi dei token, eventi di accesso ai documenti, eventi di
            invio, eventi di promemoria, eventi di firma e registri di controllo
            generati dal sistema.
          </li>
          <li>
            <strong>Dati di assistenza e comunicazione</strong>, come le email
            che invii a SignuDoc, le richieste di chiusura dell&apos;account, le
            richieste relative alla privacy e le segnalazioni su accessibilità o
            problemi del prodotto.
          </li>
          <li>
            <strong>Cookie e stato locale</strong>, come cookie di
            autenticazione, informazioni di sessione e dati limitati lato
            browser necessari per far funzionare l&apos;applicazione in modo
            sicuro.
          </li>
        </ul>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          3. Da dove provengono le informazioni
        </h2>
        <p>Raccogliamo informazioni direttamente da te quando:</p>
        <ul className="list-disc space-y-2 pl-6">
          <li>crei o utilizzi un account;</li>
          <li>carichi o invii un documento;</li>
          <li>completi, rifiuti o scarichi un pacchetto di firma;</li>
          <li>
            comunichi con noi via email o attraverso i canali di assistenza;
            oppure
          </li>
          <li>navighi o interagisci con il sito web.</li>
        </ul>
        <p>
          Generiamo inoltre informazioni automaticamente quando SignuDoc
          registra eventi di controllo, invia email transazionali, protegge le
          sessioni, applica limiti di frequenza delle richieste o archivia i
          documenti completati.
        </p>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          4. Come utilizziamo le informazioni
        </h2>
        <p>Possiamo utilizzare le informazioni per:</p>
        <ul className="list-disc space-y-2 pl-6">
          <li>creare e gestire gli account;</li>
          <li>
            fornire i flussi di firma e i pacchetti di documenti completati;
          </li>
          <li>
            verificare gli indirizzi email e inviare messaggi transazionali;
          </li>
          <li>
            conservare la cronologia delle buste, i registri di controllo e i
            log di sicurezza;
          </li>
          <li>prevenire frodi, abusi e accessi non autorizzati;</li>
          <li>
            rispondere a richieste di assistenza, relative alla privacy e
            all&apos;accessibilità;
          </li>
          <li>
            adempiere agli obblighi di legge, far rispettare gli accordi e
            risolvere le controversie; e
          </li>
          <li>
            migliorare l&apos;affidabilità, la sicurezza e la facilità
            d&apos;uso del servizio.
          </li>
        </ul>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          5. Come condividiamo le informazioni
        </h2>
        <p>
          Possiamo condividere informazioni con fornitori di servizi che ci
          aiutano a gestire SignuDoc, come fornitori di servizi di
          autenticazione, archiviazione cloud, recapito delle email, hosting,
          infrastruttura, logging, sicurezza e assistenza clienti.
        </p>
        <p>
          Possiamo inoltre divulgare informazioni quando ragionevolmente
          necessario per rispettare la legge, rispondere a procedimenti legali,
          tutelare i diritti o la sicurezza di SignuDoc, degli utenti o del
          pubblico, oppure in relazione a una fusione, acquisizione,
          finanziamento o cessione di beni.
        </p>
        <p>
          SignuDoc non è concepito come un servizio finanziato dalla pubblicità.
          Se ciò dovesse cambiare, aggiorneremo la presente Informativa sulla
          privacy prima di utilizzare le informazioni personali in modo
          sostanzialmente diverso.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          6. Conservazione
        </h2>
        <p>
          Le buste in bozza non inviate e i relativi documenti di origine
          caricati possono essere eliminati dopo un periodo di inattività, ad
          esempio 30 giorni senza attività del mittente.
        </p>
        <p>
          Le buste completate, rifiutate e annullate restano disponibili finché
          il tuo account è attivo, così puoi accedere ai documenti firmati e
          alla cronologia di controllo. Conserviamo inoltre i relativi registri
          di controllo e di sicurezza per il tempo ragionevolmente necessario a
          gestire il servizio, prevenire abusi, adempiere agli obblighi di
          legge, risolvere controversie e far rispettare gli accordi.
        </p>
        <p>
          Se chiudi il tuo account, possiamo offrirti un periodo limitato per
          esportare i dati e quindi eliminare i file dei documenti archiviati e
          i relativi dati delle buste, ad eccezione di informazioni limitate di
          cui abbiamo bisogno per la sicurezza, la prevenzione delle frodi, la
          conformità legale o la risoluzione delle controversie.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          7. Sicurezza
        </h2>
        <p>
          SignuDoc adotta misure di protezione amministrative, tecniche e
          fisiche volte a proteggere le informazioni personali, tra cui
          controlli di accesso autenticato, registrazione degli eventi di
          controllo, limiti di frequenza delle richieste, intestazioni di
          sicurezza e controlli sull&apos;archiviazione cloud. Nessun sistema è
          perfettamente sicuro e non possiamo garantire una sicurezza assoluta.
        </p>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          8. I tuoi diritti in materia di privacy
        </h2>
        <p>
          A seconda del luogo in cui vivi e della natura del tuo rapporto con
          SignuDoc, potresti avere il diritto di:
        </p>
        <ul className="list-disc space-y-2 pl-6">
          <li>
            conoscere le informazioni personali che deteniamo su di te o
            accedervi;
          </li>
          <li>richiedere la rettifica di informazioni inesatte;</li>
          <li>
            richiedere la cancellazione delle informazioni, fatte salve le
            eccezioni previste dalla legge;
          </li>
          <li>
            ricevere una copia di determinate informazioni che possiamo fornire
            manualmente;
          </li>
          <li>
            revocare il consenso quando un&apos;attività di trattamento si basa
            sul consenso; e
          </li>
          <li>
            non subire discriminazioni per aver esercitato i diritti in materia
            di privacy applicabili.
          </li>
        </ul>
        <p>
          I residenti in California possono inoltre avere il diritto di
          richiedere le categorie e gli elementi specifici di informazioni
          personali che abbiamo raccolto su di loro, di richiedere la rettifica
          di informazioni personali inesatte e di richiederne la cancellazione,
          fatte salve le esenzioni applicabili.
        </p>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          9. Come esercitare i tuoi diritti
        </h2>
        <p>
          <LegalInlineText
            parts={buildLegalContactParts("privacy_rights", privacyAddress)}
          />
        </p>
        <p>
          Prima di dare seguito a una richiesta potremmo chiederti di verificare
          la tua identità. Ad esempio, potremmo chiederti di confermare di avere
          il controllo dell&apos;indirizzo email interessato, di indicare
          attività recenti sull&apos;account o di fornire dettagli sulle buste
          sufficienti a individuare i dati che vuoi farci esaminare.
        </p>
        <p>
          Quando si applica la legge della California, ci impegniamo a
          rispondere entro 45 giorni di calendario da una richiesta verificabile
          e possiamo prorogare il termine una volta di altri 45 giorni ove
          consentito dalla legge. Quando si applicano il GDPR o leggi analoghe,
          ci impegniamo a rispondere entro un mese, fatte salve le proroghe
          consentite per richieste complesse o numerose.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          10. Cookie e archiviazione locale
        </h2>
        <p>
          SignuDoc utilizza cookie e tecnologie simili principalmente per
          l&apos;autenticazione, la continuità della sessione, la sicurezza e lo
          stato di base dell&apos;applicazione. Possiamo inoltre memorizzare
          impostazioni locali limitate necessarie a rendere utilizzabile
          l&apos;app, come le preferenze dell&apos;interfaccia e lo stato delle
          pagine per i flussi di lavoro attivi. Per i flussi di lavoro dei
          mittenti, le anteprime PDF delle bozze possono essere memorizzate
          localmente nel browser (IndexedDB) per un massimo di 24 ore, per
          migliorare le prestazioni di preparazione dei documenti.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          11. Minori e utilizzo internazionale
        </h2>
        <p>
          SignuDoc non è rivolto a minori di 13 anni e non raccogliamo
          consapevolmente informazioni personali di minori tramite il servizio.
          Se ritieni che un minore ci abbia fornito informazioni personali,
          contattaci affinché possiamo esaminare e risolvere il problema.
        </p>
        <p>
          SignuDoc è gestito per un utilizzo aziendale orientato agli Stati
          Uniti. Se accedi al servizio dall&apos;esterno degli Stati Uniti,
          prendi atto che le informazioni possono essere trattate e archiviate
          negli Stati Uniti o in altri luoghi in cui operano i nostri fornitori
          di servizi.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          12. Modifiche e contatti
        </h2>
        <p>
          Possiamo aggiornare periodicamente la presente Informativa sulla
          privacy pubblicandone una versione rivista su questa pagina. Le
          modifiche sostanziali si applicano dal momento della pubblicazione,
          salvo che sia indicata una data successiva.
        </p>
        <p>
          <LegalInlineText
            parts={buildLegalContactParts("privacy_contact", privacyAddress)}
          />
        </p>
      </section>
    </PublicDocumentShell>
  );
}
