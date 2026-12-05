import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import {
  CheckIcon,
  ClipboardCheck,
  Globe,
  Link2,
  ShieldCheck,
  XIcon,
} from "lucide-react";

import { Brand, BrandMark } from "@/components/layout/brand";
import { PublicSessionMenu } from "@/components/layout/public-session-menu";
import { PublicLegalFooter } from "@/components/layout/public-legal-links";
import { LandingDashboardPreview } from "@/components/landing/dashboard-preview";
import {
  LandingSessionLoginAction,
  LandingSessionPrimaryAction,
} from "@/components/landing/landing-session-actions";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/cn";

type WorkflowStep = {
  body: string;
  title: string;
};

type FaqItem = {
  answer: string;
  question: string;
};

const workflowSteps: readonly WorkflowStep[] = [
  {
    title: "Carica il tuo PDF",
    body: "Usa il contratto che hai già scritto. Niente modelli da ricostruire.",
  },
  {
    title: "Aggiungi i firmatari",
    body: "Scegli chi firma per primo, secondo, terzo. Ognuno riceve l'invito quando il precedente ha finito.",
  },
  {
    title: "Posiziona i campi",
    body: "Trascina sulla pagina campi di firma, iniziali, data, nome, testo, numero, casella di controllo, elenco a discesa e scelta singola.",
  },
  {
    title: "Invia e monitora",
    body: "Invia un link di firma. Sollecita chi è in ritardo. Scarica il PDF finale.",
  },
] as const;

type ComparisonRow = {
  feature: string;
  signudoc: string | boolean;
  perSeat: string | boolean;
};

const comparisonRows: readonly ComparisonRow[] = [
  {
    feature: "Prezzo",
    signudoc: "Gratis per sempre",
    perSeat: "Per utente, ogni mese",
  },
  {
    feature: "Buste al mese",
    signudoc: "Illimitate",
    perSeat: "Limitate dal piano",
  },
  {
    feature: "Firmatari per documento",
    signudoc: "Fino a 25",
    perSeat: "Varia in base al piano",
  },
  {
    feature: "Promemoria",
    signudoc: true,
    perSeat: "Solo nei piani superiori",
  },
] as const;

const faqItems: readonly FaqItem[] = [
  {
    question: "I firmatari hanno bisogno di un account SignuDoc?",
    answer:
      "No. Tu accedi per inviare i documenti, ma i tuoi firmatari devono solo cliccare su un link e firmare. Nessun account, nessuna complicazione.",
  },
  {
    question: "Quali tipi di campo posso inserire in un documento?",
    answer:
      "Firma, iniziali, data, nome, testo, numero, casella di controllo, elenco a discesa e scelta singola.",
  },
  {
    question: "Posso sollecitare un firmatario se ci mette troppo?",
    answer:
      "Sì. Premi il pulsante del promemoria e riceverà un sollecito. Non serve inviare di nuovo tutto il documento.",
  },
  {
    question: "Cosa ottengo quando tutti hanno firmato?",
    answer:
      "Ricevi il PDF firmato finale e un certificato a prova di manomissione. Li scarichi entrambi con un clic.",
  },
] as const;

type SecurityPillar = {
  body: string;
  icon: LucideIcon;
  title: string;
};

const securityPillars: readonly SecurityPillar[] = [
  {
    title: "Cifratura a riposo e in transito",
    body: "I documenti sono conservati in uno spazio di archiviazione privato e cifrato. Tutte le connessioni usano HTTPS con HSTS obbligatorio.",
    icon: ShieldCheck,
  },
  {
    title: "Registro di controllo completo",
    body: "Ogni visualizzazione, firma e rifiuto viene registrato con data, ora e indirizzo IP. Scarica il certificato in PDF come prova.",
    icon: ClipboardCheck,
  },
  {
    title: "Link di firma sicuri",
    body: "Ogni firmatario riceve un token crittografico univoco. I link scadono alla data fissata dal mittente e non possono essere indovinati né riutilizzati.",
    icon: Link2,
  },
  {
    title: "Open source",
    body: "Tutto il codice sorgente è pubblico. Esamina il modello di sicurezza, verifica la logica o installalo sulla tua infrastruttura.",
    icon: Globe,
  },
];

const sectionHeadingClassName =
  "text-[clamp(1.875rem,4vw,2.75rem)] font-extrabold leading-[1.08] tracking-[-0.035em] text-(--fg)";
const sectionLeadClassName =
  "mx-auto mt-4 max-w-xl text-[1.0625rem] leading-relaxed text-(--secondary)";

export function LandingShell() {
  return (
    <div className="flex min-h-screen flex-col text-(--fg)">
      <header className="sticky top-0 z-30 bg-[rgba(243,244,248,0.86)] backdrop-blur-md">
        <div className="page-width flex items-center justify-between gap-3 py-3 sm:py-4">
          <Brand href="/" />

          <PublicSessionMenu>
            <nav
              aria-label="Navigazione pubblica"
              className="flex items-center gap-1 sm:gap-2"
            >
              <Link
                className={cn(
                  buttonVariants({ size: "sm", variant: "ghost" }),
                  "px-3 sm:px-4",
                )}
                href="/login"
                prefetch
              >
                Accedi
              </Link>
              <Link
                className={buttonVariants({ size: "sm" })}
                href="/signup"
                prefetch
              >
                Inizia gratis
              </Link>
            </nav>
          </PublicSessionMenu>
        </div>
      </header>

      <main className="flex-1">
        <section className="page-width pb-14 pt-12 sm:pt-16 lg:pb-20 lg:pt-20">
          <div
            className="mx-auto max-w-[52rem] text-center"
            data-animate="enter"
          >
            <SectionMarker>
              Software di firma elettronica gratuito
            </SectionMarker>

            <h1 className="mx-auto max-w-[18ch] text-[clamp(2.375rem,6vw,4.25rem)] font-extrabold leading-[1.04] tracking-[-0.045em] text-(--fg)">
              Firma PDF online gratis.{" "}
              <span className="text-(--accent)">Senza trucchi.</span>
            </h1>

            <p className="mx-auto mt-5 max-w-xl text-lg leading-relaxed text-(--secondary) sm:text-[1.1875rem]">
              Carica un PDF, aggiungi i campi di firma e invia. Tutto qui.
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <LandingSessionPrimaryAction />
              <Link
                className={buttonVariants({ size: "lg", variant: "outline" })}
                href="#workflow"
              >
                Scopri come funziona
              </Link>
            </div>
          </div>

          <div
            className="mt-12 sm:mt-16"
            data-animate="enter"
            data-animate-delay="1"
          >
            <LandingDashboardPreview />
          </div>
        </section>

        <section className="scroll-mt-20 py-14 lg:py-20" id="workflow">
          <div className="page-width">
            <div className="mx-auto max-w-[40rem] text-center">
              <SectionMarker>Come funziona</SectionMarker>
              <h2 className={sectionHeadingClassName}>
                Quattro passaggi. Un documento firmato.
              </h2>
              <p className={sectionLeadClassName}>
                Carica un PDF, imposta l&apos;ordine di firma, posiziona i campi
                e invia. I tuoi firmatari non hanno nemmeno bisogno di un
                account.
              </p>
            </div>

            <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {workflowSteps.map((step, index) => (
                <li className="panel p-6" key={step.title}>
                  <span
                    aria-hidden="true"
                    className="inline-flex size-10 items-center justify-center rounded-xl bg-(--accent-soft) text-[0.9375rem] font-extrabold text-(--accent-ink)"
                  >
                    {index + 1}
                  </span>
                  <h3 className="mt-4 text-lg font-extrabold leading-tight tracking-[-0.02em] text-(--fg)">
                    {step.title}
                  </h3>
                  <p className="mt-2 text-[0.9375rem] leading-relaxed text-(--secondary)">
                    {step.body}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="py-14 lg:py-20">
          <div className="page-width">
            <div className="mx-auto max-w-[40rem] text-center">
              <SectionMarker>Sicurezza</SectionMarker>
              <h2 className={sectionHeadingClassName}>
                I tuoi documenti restano al sicuro.
              </h2>
              <p className={sectionLeadClassName}>
                Ogni PDF è cifrato, ogni azione viene registrata e ogni link di
                firma è protetto con la crittografia. Il codice è open source,
                così puoi verificarlo tu stesso.
              </p>
            </div>

            <div className="mx-auto mt-10 grid max-w-[60rem] gap-4 sm:grid-cols-2">
              {securityPillars.map((pillar) => (
                <SecurityPillarCard
                  body={pillar.body}
                  icon={pillar.icon}
                  key={pillar.title}
                  title={pillar.title}
                />
              ))}
            </div>
          </div>
        </section>

        <section className="py-14 lg:py-20">
          <div className="page-width">
            <div className="mx-auto max-w-[40rem] text-center">
              <SectionMarker>Prezzi</SectionMarker>
              <h2 className={sectionHeadingClassName}>
                Gratis batte 120 $ all&apos;anno.
              </h2>
              <p className={sectionLeadClassName}>
                Tutto ciò che vedi qui sotto è incluso. Per sempre. A 0 $.
                Guarda il confronto con un tipico piano di firma elettronica per
                utente.
              </p>
            </div>

            <div className="mx-auto mt-10 max-w-[60rem]">
              <ComparisonTable />
            </div>

            <div className="mt-8 flex flex-col items-center gap-3 text-center">
              <LandingSessionPrimaryAction />
              <p className="text-sm text-(--tertiary)">
                I tuoi firmatari non devono mai creare un account.
              </p>
            </div>
          </div>
        </section>

        <section className="py-14 lg:py-20">
          <div className="page-width">
            <div className="mx-auto max-w-[48rem]">
              <div className="text-center">
                <SectionMarker>Domande frequenti</SectionMarker>
                <h2 className={sectionHeadingClassName}>Risposte rapide.</h2>
              </div>
              <div className="mt-8 space-y-3">
                {faqItems.map((item) => (
                  <article
                    className="panel px-6 py-5 sm:px-7"
                    key={item.question}
                  >
                    <h3 className="text-lg font-extrabold leading-snug tracking-[-0.02em] text-(--fg)">
                      {item.question}
                    </h3>
                    <p className="mt-2 text-[0.9375rem] leading-relaxed text-(--secondary)">
                      {item.answer}
                    </p>
                  </article>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="page-width pb-10 pt-6 lg:pb-14">
          <div className="rounded-[2rem] bg-(--accent) px-6 py-14 text-center sm:px-10 lg:py-20">
            <div className="mx-auto max-w-[44rem]">
              <p className="text-sm font-semibold text-white/80">
                Inizia gratis
              </p>
              <h2 className="mt-3 text-[clamp(2rem,4.5vw,3.25rem)] font-extrabold leading-[1.06] tracking-[-0.04em] text-white">
                Invia il tuo prossimo contratto. Offriamo noi.
              </h2>
              <p className="mx-auto mt-4 max-w-xl text-[1.0625rem] leading-relaxed text-white/85">
                Nessuna carta di credito. Nessun costo per busta. Carica e
                invia.
              </p>

              <div className="mt-8 flex flex-wrap justify-center gap-3">
                <LandingSessionPrimaryAction tone="inverse" />
                <LandingSessionLoginAction tone="inverse" />
              </div>

              <p className="mt-7 text-sm text-white/75">
                Gratis • nessun account per i firmatari • fino a 25 firmatari
                per documento
              </p>
            </div>
          </div>
        </section>
      </main>

      <PublicLegalFooter />
    </div>
  );
}

function SectionMarker({ children }: { children: string }) {
  return (
    <p className="mb-5 flex justify-center">
      <span className="pill pill-accent px-3.5 py-1 text-[0.8125rem]">
        {children}
      </span>
    </p>
  );
}

function SecurityPillarCard({ body, icon: Icon, title }: SecurityPillar) {
  return (
    <div className="panel flex gap-4 p-6">
      <span
        aria-hidden="true"
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-(--accent-soft) text-(--accent)"
      >
        <Icon className="size-5" strokeWidth={2} />
      </span>
      <div>
        <h3 className="text-[1.0625rem] font-extrabold leading-tight tracking-[-0.02em] text-(--fg)">
          {title}
        </h3>
        <p className="mt-1.5 text-[0.9375rem] leading-relaxed text-(--secondary)">
          {body}
        </p>
      </div>
    </div>
  );
}

function ComparisonTable() {
  return (
    <div className="panel overflow-hidden">
      {/* Desktop table */}
      <div className="hidden p-3 sm:block">
        <table className="w-full border-separate border-spacing-0 text-left">
          <thead>
            <tr>
              <th className="w-[36%] px-5 py-4 text-[0.8125rem] font-semibold text-(--tertiary)">
                Funzionalità
              </th>
              <th className="w-[32%] rounded-t-2xl bg-(--accent-softer) px-5 py-4 text-center">
                <span className="inline-flex items-center gap-2 text-[1.0625rem] font-extrabold tracking-[-0.02em] text-(--fg)">
                  <BrandMark className="size-6 rounded-[0.5rem]" />
                  SignuDoc
                </span>
              </th>
              <th className="w-[32%] px-5 py-4 text-center">
                <span className="text-[1.0625rem] font-bold tracking-[-0.02em] text-(--tertiary)">
                  Piani per utente
                </span>
              </th>
            </tr>
          </thead>
          <tbody>
            {comparisonRows.map((row, index) => (
              <tr key={row.feature}>
                <td className="border-t border-(--border) px-5 py-4 text-[0.9375rem] font-semibold text-(--fg)">
                  {row.feature}
                </td>
                <td
                  className={cn(
                    "border-t border-[rgb(var(--accent-rgb)/0.12)] bg-(--accent-softer) px-5 py-4 text-center",
                    index === comparisonRows.length - 1 && "rounded-b-2xl",
                  )}
                >
                  <ComparisonValue advantage value={row.signudoc} />
                </td>
                <td className="border-t border-(--border) px-5 py-4 text-center text-(--secondary)">
                  <ComparisonValue value={row.perSeat} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile stacked layout */}
      <div className="space-y-3 p-4 sm:hidden">
        {comparisonRows.map((row) => (
          <div className="well overflow-hidden" key={row.feature}>
            <p className="px-4 pb-2 pt-3.5 text-[0.8125rem] font-semibold text-(--tertiary)">
              {row.feature}
            </p>
            <ComparisonMobileRow
              advantage
              label="SignuDoc"
              value={row.signudoc}
            />
            <ComparisonMobileRow label="Piani per utente" value={row.perSeat} />
          </div>
        ))}
      </div>
    </div>
  );
}

function ComparisonMobileRow({
  advantage = false,
  label,
  value,
}: {
  advantage?: boolean;
  label: string;
  value: string | boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-4 px-4 py-3",
        advantage ? "bg-(--accent-softer)" : "text-(--secondary)",
      )}
    >
      <span
        className={cn(
          "text-sm",
          advantage ? "font-extrabold text-(--fg)" : "font-semibold",
        )}
      >
        {label}
      </span>
      <span className="max-w-[58%] text-right">
        <ComparisonValue advantage={advantage} value={value} />
      </span>
    </div>
  );
}

function ComparisonValue({
  advantage = false,
  value,
}: {
  advantage?: boolean;
  value: string | boolean;
}) {
  if (typeof value === "boolean") {
    return value ? (
      <span className="inline-flex size-7 items-center justify-center rounded-full bg-(--success-soft) text-(--success)">
        <CheckIcon aria-hidden="true" className="size-4" strokeWidth={3} />
        <span className="sr-only">Incluso</span>
      </span>
    ) : (
      <span className="inline-flex size-7 items-center justify-center rounded-full bg-(--danger-soft) text-(--danger)">
        <XIcon aria-hidden="true" className="size-4" strokeWidth={3} />
        <span className="sr-only">Non incluso</span>
      </span>
    );
  }

  return (
    <span
      className={cn(
        "text-[0.9375rem] leading-relaxed",
        advantage && "font-extrabold text-(--accent-ink)",
      )}
    >
      {value}
    </span>
  );
}
