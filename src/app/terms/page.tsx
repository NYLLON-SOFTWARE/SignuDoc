import type { Metadata } from "next";

import { LegalInlineText } from "@/components/layout/legal-inline-text";
import { PublicDocumentShell } from "@/components/layout/public-document-shell";
import { requireHostedMode } from "@/lib/hosted-pages";
import { buildLegalContactParts } from "@/lib/legal";
import { findPublicSupportAddress } from "@/lib/public-contact";

export const metadata: Metadata = {
  description:
    "Consulta i termini che regolano l'utilizzo del servizio pubblico di firma elettronica SignuDoc.",
  title: "Termini di servizio | SignuDoc",
};

export default async function TermsPage() {
  await requireHostedMode();

  const supportAddress = await findPublicSupportAddress();

  return (
    <PublicDocumentShell
      description="I presenti Termini di servizio regolano l'accesso a SignuDoc e il suo utilizzo. Sono redatti per un prodotto di firma elettronica statunitense in fase di lancio, destinato a normali accordi commerciali e flussi di lavoro commerciali."
      lastUpdated="21 marzo 2026"
      title="Termini di servizio"
    >
      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          1. Panoramica
        </h2>
        <p>
          Creando un account, caricando un documento, inviando una busta o
          firmando tramite SignuDoc, accetti i presenti Termini. Se utilizzi
          SignuDoc per conto di una società o di un&apos;altra organizzazione,
          dichiari di essere autorizzato a vincolare tale organizzazione ai
          presenti Termini.
        </p>
        <p>
          SignuDoc fornisce software per preparare, inviare, firmare e
          archiviare documenti elettronici. SignuDoc non è uno studio legale,
          non è il tuo avvocato, non fornisce consulenza legale e non stabilisce
          se un determinato documento sia giuridicamente idoneo alla firma
          elettronica in una qualsiasi giurisdizione.
        </p>
        <p>
          SignuDoc è attualmente offerto per l&apos;utilizzo da parte di imprese
          e organizzazioni con sede negli Stati Uniti.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          2. Requisiti e poteri
        </h2>
        <p>
          Puoi utilizzare SignuDoc solo se sei in grado di concludere un
          contratto vincolante ai sensi della legge applicabile e solo per scopi
          aziendali o organizzativi leciti. Sei responsabile di verificare che
          ciascun mittente, firmatario e destinatario abbia il potere di agire
          per la parte che rappresenta.
        </p>
        <p>
          Sei inoltre responsabile di stabilire se la tua transazione richieda
          testimoni, autenticazione notarile, consegna in formato cartaceo,
          regole di conservazione particolari o una forma di firma che SignuDoc
          non fornisce.
        </p>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          3. Utilizzo consentito e documenti esclusi
        </h2>
        <p>
          SignuDoc è destinato a normali accordi commerciali e documenti
          commerciali analoghi, come accordi di riservatezza (NDA), statement of
          work, accordi con fornitori, contratti di servizi, approvazioni di
          acquisto e documenti aziendali simili.
        </p>
        <p>
          Non devi utilizzare SignuDoc per documenti o comunicazioni esclusi
          dall&apos;ambito di utilizzo consentito di SignuDoc, tra cui:
        </p>
        <ul className="list-disc space-y-2 pl-6">
          <li>testamenti, codicilli e trust testamentari;</li>
          <li>adozioni, divorzi o altre materie di diritto di famiglia;</li>
          <li>
            provvedimenti giudiziari, comunicazioni del tribunale, atti
            processuali o altri documenti giudiziari ufficiali;
          </li>
          <li>
            comunicazioni di cessazione o interruzione di servizi di pubblica
            utilità, inclusi acqua, riscaldamento o energia elettrica;
          </li>
          <li>
            comunicazioni di inadempimento, decadenza dal beneficio del termine,
            ripossesso, pignoramento immobiliare, sfratto o diritto di sanare
            l&apos;inadempimento relative a un&apos;abitazione principale;
          </li>
          <li>
            cessazione o interruzione di prestazioni di assicurazione sanitaria
            o di assicurazione sulla vita;
          </li>
          <li>
            avvisi di richiamo di prodotti o comunicazioni di gravi difetti di
            prodotti che rischiano di mettere in pericolo la salute o la
            sicurezza;
          </li>
          <li>
            documenti che devono accompagnare il trasporto o la manipolazione di
            materiali pericolosi, pesticidi o altri materiali tossici o
            pericolosi; e
          </li>
          <li>
            informative ai consumatori richieste per legge o altri flussi di
            lavoro che richiedono una procedura separata di consenso del
            consumatore ai sensi dell&apos;E-SIGN Act prima che il documento
            possa essere consegnato elettronicamente.
          </li>
        </ul>
        <p>
          Se un documento rientra in una categoria regolamentata, rilevante per
          la sicurezza, di informativa ai consumatori, di pianificazione
          successoria, giudiziaria o di diritto di famiglia, non utilizzare
          SignuDoc per quel flusso di lavoro. Inviando una busta, confermi che
          il documento è un normale accordo commerciale che rientra
          nell&apos;utilizzo consentito di SignuDoc.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          4. Responsabilità del mittente
        </h2>
        <p>
          I mittenti sono responsabili dei contenuti che caricano,
          dell&apos;ordine di instradamento che configurano, dei campi che
          posizionano, dei destinatari che invitano e dell&apos;adeguatezza
          giuridica della procedura risultante. Devi disporre dei diritti e
          delle autorizzazioni necessari per caricare il documento e richiedere
          la firma a ciascun destinatario.
        </p>
        <p>
          Sei responsabile di mantenere accurati i recapiti dei firmatari, di
          evitare buste fuorvianti o ingannevoli e di assicurarti che eventuali
          comunicazioni, informative o procedure offline obbligatorie siano
          gestite al di fuori di SignuDoc quando necessario.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          5. Firme e documenti elettronici
        </h2>
        <p>
          Per i documenti che rientrano nell&apos;ambito consentito di SignuDoc,
          SignuDoc è progettato per supportare le firme e i documenti
          elettronici standard utilizzati negli Stati Uniti ai sensi di leggi
          come l&apos;Electronic Signatures in Global and National Commerce Act
          (E-SIGN) e delle leggi statali sulle transazioni elettroniche come
          l&apos;UETA, ove applicabili.
        </p>
        <p>
          SignuDoc non fornisce firme elettroniche qualificate ai sensi del
          regolamento eIDAS e non garantisce che un flusso di lavoro SignuDoc
          soddisfi regimi specifici di singoli paesi in materia di servizi
          fiduciari, certificati, verifica dell&apos;identità o autenticazione
          notarile al di fuori del normale contesto statunitense della firma
          elettronica.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          6. Sicurezza dell&apos;account e utilizzo accettabile
        </h2>
        <p>
          Sei responsabile di proteggere le tue credenziali, limitare
          l&apos;accesso al tuo account e avvisare tempestivamente SignuDoc se
          sospetti un utilizzo non autorizzato. Non puoi utilizzare SignuDoc per
          violare la legge, violare diritti altrui, trasmettere malware,
          molestare i destinatari, estrarre dati in modo automatizzato,
          interferire con il funzionamento del servizio o tentare di aggirare i
          controlli di accesso o i limiti di frequenza delle richieste.
        </p>
        <p>
          Non puoi utilizzare SignuDoc per spacciarti per un&apos;altra persona,
          per raccogliere firme con l&apos;inganno o per inviare spam o messaggi
          massivi non collegati a un effettivo flusso di firma.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          7. Modifiche al servizio, disponibilità e documenti
        </h2>
        <p>
          SignuDoc può modificare, migliorare, sospendere o interrompere
          funzionalità in qualsiasi momento. Con l&apos;evoluzione del servizio
          possiamo introdurre limiti alle dimensioni dei documenti, al numero di
          firmatari, all&apos;archiviazione o alla conservazione. Possiamo
          inoltre rimuovere contenuti o sospendere account che sembrano violare
          i presenti Termini o che creano rischi legali, operativi o di
          sicurezza.
        </p>
        <p>
          Ti consigliamo di scaricare e conservare copie personali dei documenti
          completati importanti. L&apos;archiviazione dei documenti ospitata da
          SignuDoc è una funzionalità di comodità ed è soggetta alle pratiche di
          conservazione ed eliminazione descritte nell&apos;Informativa sulla
          privacy.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          8. Proprietà intellettuale e tuoi contenuti
        </h2>
        <p>
          Nei rapporti tra te e SignuDoc, mantieni la proprietà dei documenti e
          dei dati che carichi, fatti salvi i diritti necessari a SignuDoc e ai
          suoi fornitori di servizi per ospitare, trattare, trasmettere,
          visualizzare, proteggere e archiviare tali contenuti al fine di
          gestire il servizio.
        </p>
        <p>
          SignuDoc e il relativo marchio, software, interfaccia e materiali
          correlati sono protetti dalle leggi applicabili in materia di
          proprietà intellettuale. Salvo quanto espressamente consentito dalla
          legge, non puoi copiare, rivendere, decompilare o sottoporre a reverse
          engineering il servizio, né crearne opere derivate.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          9. Sospensione, cessazione e chiusura dell&apos;account
        </h2>
        <p>
          Puoi smettere di utilizzare il servizio in qualsiasi momento. SignuDoc
          può sospendere o revocare l&apos;accesso se ritiene ragionevolmente
          che tu abbia violato i presenti Termini, utilizzato il servizio al di
          fuori del suo ambito consentito o creato rischi di sicurezza, di frode
          o legali.
        </p>
        <p>
          <LegalInlineText
            parts={buildLegalContactParts("terms_closure", supportAddress)}
          />{" "}
          Prima di chiudere il tuo account, scarica tutti i documenti che vuoi
          conservare. Dopo la chiusura, SignuDoc può offrire un periodo limitato
          per esportare i dati e quindi eliminare i file dei documenti
          archiviati e i relativi dati delle buste, ad eccezione di informazioni
          limitate conservate per la sicurezza, la prevenzione delle frodi, la
          conformità legale o la risoluzione delle controversie.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          10. Esclusioni di garanzia
        </h2>
        <p>
          Nella misura massima consentita dalla legge, SignuDoc è fornito
          &quot;così com&apos;è&quot; e &quot;come disponibile&quot;. SignuDoc
          esclude qualsiasi garanzia, espressa, implicita, legale o di altro
          tipo, incluse le garanzie implicite di commerciabilità, idoneità a uno
          scopo particolare, titolarità, non violazione, accuratezza,
          disponibilità ininterrotta e adeguatezza giuridica per qualsiasi
          transazione specifica.
        </p>
        <p>
          SignuDoc non garantisce che un determinato flusso di lavoro sarà
          ritenuto valido in giudizio, accettato da un&apos;autorità di
          regolamentazione o adatto a un tipo di documento regolamentato o
          escluso. Ti consigliamo di rivolgerti a un consulente legale per
          questioni relative all&apos;efficacia dei documenti, alla
          conservazione, alle informative ai consumatori,
          all&apos;autenticazione notarile o ai requisiti specifici di una
          giurisdizione.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          11. Limitazione di responsabilità
        </h2>
        <p>
          Nella misura massima consentita dalla legge, SignuDoc e le sue società
          affiliate, i suoi fornitori di servizi, licenzianti e personale non
          saranno responsabili per danni indiretti, incidentali, speciali,
          consequenziali, esemplari o punitivi, né per perdite di profitti,
          ricavi, avviamento, dati o utilizzo, derivanti dal servizio o dai
          presenti Termini o a essi correlati.
        </p>
        <p>
          Nella misura massima consentita dalla legge, la responsabilità
          complessiva di SignuDoc per tutte le pretese derivanti dal servizio o
          dai presenti Termini o a essi correlate non supererà il maggiore tra
          l&apos;importo che hai pagato a SignuDoc per il servizio nei 12 mesi
          precedenti l&apos;evento che ha dato origine alla pretesa e cento
          dollari statunitensi (100 USD).
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          12. Manleva
        </h2>
        <p>
          Ti impegni a difendere, manlevare e tenere indenni SignuDoc e le sue
          società affiliate, i suoi fornitori di servizi, licenzianti e
          personale da e contro pretese, perdite, danni, responsabilità, costi e
          spese (incluse ragionevoli spese legali) derivanti dai tuoi documenti,
          dal tuo utilizzo del servizio, dalla tua violazione dei presenti
          Termini o dalla tua violazione della legge o dei diritti di
          un&apos;altra persona, o a essi correlati.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          13. Legge applicabile e modifiche
        </h2>
        <p>
          Salvo diversa disposizione della legge applicabile, i presenti Termini
          sono regolati dalla legge federale statunitense applicabile e dalla
          legge dello stato in cui è costituito il gestore di SignuDoc, senza
          riguardo alle norme sul conflitto di leggi. Tu e SignuDoc accettate la
          competenza esclusiva dei tribunali statali o federali di quella
          località per le controversie che possono essere portate in giudizio.
        </p>
        <p>
          SignuDoc può aggiornare periodicamente i presenti Termini
          pubblicandone una versione rivista su questa pagina. I Termini
          aggiornati si applicano dal momento della pubblicazione, salvo che sia
          indicata una data di efficacia successiva.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          14. Contatti
        </h2>
        <p>
          <LegalInlineText
            parts={buildLegalContactParts("terms_contact", supportAddress)}
          />
        </p>
      </section>
    </PublicDocumentShell>
  );
}
