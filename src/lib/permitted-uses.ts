// What documents this software may be used for, shown on every install at
// /electronic-signatures and confirmed by the sender before each send. The
// version is stored with each send, so the record shows which list the
// sender confirmed.

export const PERMITTED_USE_VERSION = "2026-11-14";
export const PERMITTED_USE_PATH = "/electronic-signatures";

export type UseSection = { heading: string; items: string[] };

/** Documents the US laws exclude from electronic signature (ESIGN 103, UETA 3). */
export const US_EXCLUDED_DOCUMENTS: string[] = [
  "Testamenti, codicilli e trust testamentari.",
  "Adozione, divorzio e altre questioni di diritto di famiglia.",
  "Ordinanze, notifiche e atti giudiziari ufficiali, come memorie e atti di parte.",
  "Avvisi di inadempimento, pignoramento, sfratto o recupero del bene in base a un contratto di credito o di locazione di un'abitazione principale.",
  "Avvisi di sospensione o cessazione di servizi pubblici essenziali (acqua, riscaldamento, energia elettrica).",
  "Avvisi di sospensione o cessazione di coperture assicurative sanitarie o sulla vita (escluse le rendite).",
  "Avvisi di richiamo di prodotti e avvisi di difetti rilevanti che mettono a rischio la salute o la sicurezza.",
  "Documenti che devono accompagnare il trasporto o la movimentazione di materiali pericolosi, pesticidi o altre sostanze tossiche o pericolose.",
  "Gran parte dello Uniform Commercial Code diversa da vendite e locazioni (ad esempio titoli negoziabili come i pagherò destinati a essere trasferiti).",
  "Qualsiasi altro documento che il tuo stato o paese richiede in forma cartacea, autenticato da un notaio o firmato in presenza di testimoni, come molti atti di trasferimento di beni immobili.",
];

/** Documents that the EU and member states commonly keep out of simple e-signatures. */
export const EU_LIMITS: string[] = [
  "Contratti che costituiscono o trasferiscono diritti su beni immobili (diversi dalla locazione), per i quali la maggior parte degli Stati membri richiede la forma notarile.",
  "Contratti che per legge richiedono l'intervento di un tribunale, di un'autorità pubblica o di un notaio.",
  "Contratti di fideiussione e di garanzia prestati da consumatori, e questioni di diritto di famiglia o successorio, in molti Stati membri.",
  "Qualsiasi documento per cui la legge applicabile richiede una firma elettronica qualificata (QES), a meno che questa installazione non disponga di un provider di firma e la busta sia inviata con firme qualificate, con ogni firmatario titolare di un certificato qualificato.",
];

export const WHAT_IT_IS: UseSection = {
  heading: "Che cos'è SignuDoc",
  items: [
    "Uno strumento per i normali accordi commerciali: contratti di vendita e di servizi, NDA, lettere di offerta, ordini di acquisto, moduli di consenso e di approvazione e documenti simili.",
    "Negli Stati Uniti, le firme apposte qui sono firme elettroniche ai sensi di ESIGN e UETA (e dell'ESRA dello Stato di New York).",
    "Nell'UE e nel Regno Unito, sono firme elettroniche semplici (SES) ai sensi del regolamento eIDAS. Un tribunale non può rifiutarle solo perché sono elettroniche, ma potresti dover dimostrare chi ha firmato. Il certificato di controllo, il PDF sigillato e il codice di accesso o il codice via email facoltativi aiutano a farlo.",
  ],
};

export const WHAT_IT_IS_NOT: UseSection = {
  heading: "Che cosa non è SignuDoc",
  items: [
    "Non è, nella configurazione standard, una firma elettronica avanzata (AdES) o qualificata (QES) ai sensi del regolamento eIDAS. Un'installazione può aggiungere un provider di firma e allora un mittente può chiedere a ogni firmatario di firmare tramite esso con una firma avanzata o qualificata a proprio nome; senza un provider, il sigillo sui PDF completati è quello dell'installazione oppure, con un certificato di sigillo acquistato dall'organizzazione, un sigillo elettronico avanzato dell'organizzazione, non dei firmatari.",
    "Non è, nella configurazione standard, un sistema convalidato secondo la norma FDA 21 CFR Part 11. Un amministratore può attivare la modalità Part 11 (i firmatari firmano con i propri account confermati e la propria password e ogni firma ne riporta il significato), ma la tua organizzazione deve comunque convalidare l'installazione, redigere e seguire le proprie procedure e certificare le proprie firme elettroniche presso la FDA.",
    "Non è un servizio coperto da HIPAA. Non inviare informazioni sanitarie protette a meno che la tua organizzazione non abbia propri accordi e controlli per ogni servizio utilizzato dall'installazione.",
    "Non è un sistema di informativa ai consumatori oltre all'accordo sui documenti elettronici che ogni firmatario fornisce. Se una legge ti impone di consegnare per via elettronica specifici avvisi ai consumatori, verifica che le relative regole siano rispettate.",
    "Non è una consulenza legale. Chi gestisce questa installazione decide per quali documenti può essere utilizzata.",
  ],
};
