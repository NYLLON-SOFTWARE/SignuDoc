"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";

import { FieldShell, ShellButton } from "@/components/shared/form-shell";
import { ApiKeysPanel } from "@/components/settings/api-keys-panel";
import { BrandingPanel } from "@/components/settings/branding-panel";
import { EmbeddingPanel } from "@/components/settings/embedding-panel";
import { Part11Panel } from "@/components/settings/part11-panel";
import { PeoplePanel } from "@/components/settings/people-panel";
import { SecurityPanel } from "@/components/settings/security-panel";
import { SignerDataPanel } from "@/components/settings/signer-data-panel";
import { TeamsPanel } from "@/components/settings/teams-panel";
import { WebhooksPanel } from "@/components/settings/webhooks-panel";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  CUSTOM_DISCLOSURE_LEGAL_NOTE,
  CUSTOM_DISCLOSURE_NOTICE,
  tidyDisclosureText,
} from "@/lib/consent-disclosure-notice";
import type { EmailDnsRecord, EmailStatus } from "@/lib/email-status";
import type {
  OrganizationSettingsField,
  OrganizationSettingsView,
} from "@/lib/organization-settings";
import type { SignupMode } from "@/lib/signup-policy";

// The administrator's part of Settings: what the install is called, who can
// sign up, where email comes from, and whether email works yet.

const GENERIC_ERROR_MESSAGE = "Si è verificato un errore. Riprova.";
const RESEND_DOMAINS_URL = "https://resend.com/domains";
const RESEND_MARKETPLACE_URL = "https://vercel.com/marketplace/resend";

type OrganizationSettingsProps = {
  initialSettings: OrganizationSettingsView;
};

type FormErrors = Partial<Record<OrganizationSettingsField, string>>;

type Feedback = {
  message: string;
  tone: "error" | "success";
} | null;

type SettingsResponse = {
  error?: string;
  fieldErrors?: FormErrors;
  settings?: OrganizationSettingsView;
} | null;

type EmailResponse = {
  error?: string;
  status?: EmailStatus;
  test?: { sent: true; to: string } | { sent: false; message: string };
} | null;

type EmailAction = "add_domain" | "recheck" | "send_test";

const signupModeOptions: Array<{
  description: string;
  label: string;
  value: SignupMode;
}> = [
  {
    description:
      "Solo le persone con un indirizzo email in uno dei tuoi domini possono creare un account.",
    label: "Persone della mia organizzazione",
    value: "domains",
  },
  {
    description: "Nessun nuovo utente può creare un account.",
    label: "Nessuno",
    value: "closed",
  },
  {
    description: "Chiunque trovi questo sito può creare un account.",
    label: "Chiunque",
    value: "open",
  },
];

export function OrganizationSettings({
  initialSettings,
}: OrganizationSettingsProps) {
  const router = useRouter();
  const [values, setValues] = useState(initialSettings);
  const [errors, setErrors] = useState<FormErrors>({});
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [isSaving, setIsSaving] = useState(false);
  // Bumped after a save, so the email panel looks again: a new sender
  // address means a different domain to check.
  const [emailRevision, setEmailRevision] = useState(0);
  // The disclosure as last saved, to tell whether a save changes it.
  const [savedConsentDisclosure, setSavedConsentDisclosure] = useState(
    initialSettings.consentDisclosure,
  );
  const [isDisclosureNoticeOpen, setIsDisclosureNoticeOpen] = useState(false);

  function handleChange(field: OrganizationSettingsField) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      const nextValue = event.target.value;

      setValues((currentValues) => ({ ...currentValues, [field]: nextValue }));
      setErrors((currentErrors) => ({ ...currentErrors, [field]: undefined }));
      setFeedback(null);
    };
  }

  function setConsentDisclosure(consentDisclosure: string) {
    setValues((currentValues) => ({ ...currentValues, consentDisclosure }));
    setErrors((currentErrors) => ({
      ...currentErrors,
      consentDisclosure: undefined,
    }));
    setFeedback(null);
  }

  function handleBrandColorChange(brandColor: string) {
    setValues((currentValues) => ({ ...currentValues, brandColor }));
    setErrors((currentErrors) => ({ ...currentErrors, brandColor: undefined }));
    setFeedback(null);
  }

  function handleSignupModeChange(signupMode: SignupMode) {
    setValues((currentValues) => ({ ...currentValues, signupMode }));
    setErrors((currentErrors) => ({
      ...currentErrors,
      allowedEmailDomains: undefined,
      signupMode: undefined,
    }));
    setFeedback(null);
  }

  /**
   * Whether saving puts the administrator's own words in place of what
   * signers read now, which needs them to agree to the notice first. Going
   * back to the standard text, or saving the same words again, does not.
   */
  function savingChangesToOwnDisclosure(): boolean {
    const next = tidyDisclosureText(values.consentDisclosure);

    return (
      !values.hosted &&
      next.length > 0 &&
      next !== tidyDisclosureText(values.defaultConsentDisclosure) &&
      next !== tidyDisclosureText(savedConsentDisclosure)
    );
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSaving) {
      return;
    }

    if (savingChangesToOwnDisclosure()) {
      setIsDisclosureNoticeOpen(true);
      return;
    }

    void saveSettings(false);
  }

  async function saveSettings(disclosureNoticeAgreed: boolean) {
    setIsDisclosureNoticeOpen(false);
    setErrors({});
    setFeedback(null);
    setIsSaving(true);

    try {
      const response = await fetch("/api/admin/settings", {
        body: JSON.stringify({
          allowedEmailDomains: values.allowedEmailDomains,
          brandColor: values.brandColor,
          consentDisclosure: values.consentDisclosure,
          consentDisclosureAcknowledged: disclosureNoticeAgreed,
          organizationName: values.organizationName,
          privacyUrl: values.privacyUrl,
          retentionDays: values.retentionDays,
          senderAddress: values.senderAddress,
          signupMode: values.signupMode,
          supportAddress: values.supportAddress,
          termsUrl: values.termsUrl,
        }),
        headers: { "content-type": "application/json" },
        method: "PUT",
      });
      const payload = (await response
        .json()
        .catch(() => null)) as SettingsResponse;

      if (!response.ok || !payload?.settings) {
        setErrors(payload?.fieldErrors ?? {});
        setFeedback({
          message: payload?.error ?? GENERIC_ERROR_MESSAGE,
          tone: "error",
        });
        return;
      }

      setValues(payload.settings);
      setSavedConsentDisclosure(payload.settings.consentDisclosure);
      setEmailRevision((revision) => revision + 1);
      setFeedback({
        message: "Impostazioni dell'organizzazione salvate.",
        tone: "success",
      });
      // The header and the accent color come from the layout around this
      // page, which only looks them up again when asked to.
      router.refresh();
    } catch {
      setFeedback({ message: GENERIC_ERROR_MESSAGE, tone: "error" });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section
      className="panel scroll-mt-6 p-6 sm:p-8"
      data-animate="enter"
      data-animate-delay="2"
      id="organization"
    >
      <div className="space-y-8">
        <div className="space-y-2">
          <p className="section-eyebrow">Amministratore</p>
          <h2 className="text-2xl font-extrabold tracking-[-0.03em] text-(--fg)">
            Organizzazione
          </h2>
          <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
            Queste impostazioni valgono per chiunque usi questo sito. Solo tu,
            in quanto amministratore, puoi vederle e modificarle.
          </p>
        </div>

        {feedback ? (
          <p
            className={`notice ${
              feedback.tone === "success" ? "notice-success" : "notice-danger"
            }`}
            role={feedback.tone === "error" ? "alert" : "status"}
          >
            {feedback.message}
          </p>
        ) : null}

        <form className="space-y-8" noValidate onSubmit={handleSubmit}>
          <div className="grid gap-4 sm:grid-cols-2">
            <FieldShell
              disabled={isSaving}
              error={errors.organizationName}
              helper="Mostrato nell'intestazione e in ogni email inviata da questo sito."
              label="Nome dell'organizzazione"
              name="organization-name"
              onChange={handleChange("organizationName")}
              readOnly={false}
              value={values.organizationName}
            />
          </div>

          {/* The hosted service runs under its own name, mark and color. */}
          {!values.hosted ? (
            <BrandingPanel
              brandColor={values.brandColor}
              brandColorError={errors.brandColor}
              disabled={isSaving}
              logoUrl={values.logoUrl}
              onBrandColorChange={handleBrandColorChange}
              onLogoChange={(logoUrl) =>
                setValues((currentValues) => ({ ...currentValues, logoUrl }))
              }
            />
          ) : null}

          <fieldset className="space-y-4 border-t border-(--border) pt-8">
            <legend className="float-left mb-4 w-full text-lg font-extrabold tracking-[-0.02em] text-(--fg)">
              Chi può creare un account
            </legend>
            <p className="clear-both max-w-2xl text-sm leading-6 text-(--secondary)">
              {values.part11Mode
                ? "La modalità Part 11 è attiva, quindi questa regola vale anche per i firmatari. Una busta Part 11 viene inviata solo a chi ha un account qui e la cui identità è stata confermata da un amministratore in Persone: scegli una regola che consenta ai tuoi destinatari di crearne uno."
                : "Riguarda chi invia documenti. Chi riceve un documento da firmare non ha bisogno di un account."}
            </p>
            <div className="space-y-3">
              {signupModeOptions.map((option) => (
                <label
                  className="flex cursor-pointer items-start gap-3 rounded-2xl bg-(--surface) px-4 py-3.5 ring-2 ring-transparent transition has-[:checked]:bg-(--accent-softer) has-[:checked]:ring-(--accent)"
                  key={option.value}
                >
                  <input
                    checked={values.signupMode === option.value}
                    className="mt-1 size-4 accent-(--accent)"
                    disabled={isSaving}
                    name="signup-mode"
                    onChange={() => handleSignupModeChange(option.value)}
                    type="radio"
                    value={option.value}
                  />
                  <span className="space-y-1">
                    <span className="block text-sm font-bold text-(--fg)">
                      {option.label}
                    </span>
                    <span className="block text-sm leading-6 text-(--secondary)">
                      {option.description}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            {values.signupMode === "domains" || errors.allowedEmailDomains ? (
              <div className="max-w-xl">
                <FieldShell
                  disabled={isSaving}
                  error={errors.allowedEmailDomains}
                  helper="Separa più domini con una virgola."
                  label="Domini email"
                  name="allowed-email-domains"
                  onChange={handleChange("allowedEmailDomains")}
                  placeholder="yourcompany.com"
                  readOnly={false}
                  value={values.allowedEmailDomains}
                />
              </div>
            ) : null}
          </fieldset>

          <div className="space-y-5 border-t border-(--border) pt-8">
            <h3 className="text-lg font-extrabold tracking-[-0.02em] text-(--fg)">
              Indirizzi email
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <FieldShell
                disabled={isSaving || values.senderAddressFromEnv}
                error={errors.senderAddress}
                helper={
                  values.senderAddressFromEnv
                    ? "Impostato dalla variabile d'ambiente RESEND_FROM_EMAIL."
                    : "L'indirizzo da cui partono le email, in un dominio di tua proprietà. Un sottodominio come notifications@sign.yourcompany.com tiene la posta di questo sito separata dalla tua email di tutti i giorni."
                }
                label="Invia email da"
                name="sender-address"
                onChange={handleChange("senderAddress")}
                placeholder="sign@yourcompany.com"
                readOnly={values.senderAddressFromEnv}
                type="email"
                value={values.senderAddress}
              />
              <FieldShell
                disabled={isSaving || values.supportAddressFromEnv}
                error={errors.supportAddress}
                helper={
                  values.supportAddressFromEnv
                    ? "Impostato dalla variabile d'ambiente SUPPORT_EMAIL."
                    : "Dove arrivano le risposte e le domande dei firmatari."
                }
                label="Indirizzo di assistenza"
                name="support-address"
                onChange={handleChange("supportAddress")}
                placeholder="help@yourcompany.com"
                readOnly={values.supportAddressFromEnv}
                type="email"
                value={values.supportAddress}
              />
            </div>
          </div>

          {!values.hosted ? (
            <div className="space-y-5 border-t border-(--border) pt-8">
              <div className="space-y-2">
                <h3 className="text-lg font-extrabold tracking-[-0.02em] text-(--fg)">
                  I tuoi termini e la tua informativa sulla privacy
                </h3>
                <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
                  Facoltativo. Link a pagine del tuo sito web, mostrati nel piè
                  di pagina di questo sito e delle sue email.
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <FieldShell
                  disabled={isSaving}
                  error={errors.termsUrl}
                  label="Link ai termini"
                  name="terms-url"
                  onChange={handleChange("termsUrl")}
                  placeholder="https://yourcompany.com/terms"
                  readOnly={false}
                  value={values.termsUrl}
                />
                <FieldShell
                  disabled={isSaving}
                  error={errors.privacyUrl}
                  label="Link all'informativa sulla privacy"
                  name="privacy-url"
                  onChange={handleChange("privacyUrl")}
                  placeholder="https://yourcompany.com/privacy"
                  readOnly={false}
                  value={values.privacyUrl}
                />
              </div>
              <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
                Senza un link all&apos;informativa sulla privacy, i firmatari
                vedono{" "}
                <a
                  className="font-semibold text-(--accent-ink) underline decoration-[rgb(var(--accent-rgb)/0.35)] underline-offset-4"
                  href="/signer-privacy"
                  target="_blank"
                >
                  un&apos;informativa generata da queste impostazioni
                </a>
                . Verifica che sia adatta alla tua organizzazione.
              </p>
            </div>
          ) : null}

          {!values.hosted ? (
            <div className="space-y-5 border-t border-(--border) pt-8">
              <div className="space-y-2">
                <h3 className="text-lg font-extrabold tracking-[-0.02em] text-(--fg)">
                  Cosa accettano i firmatari prima di firmare
                </h3>
                <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
                  Facoltativo. Prima di firmare, i firmatari leggono questo
                  testo e spuntano una casella per accettare l&apos;uso di
                  documenti e firme elettronici. Lascialo vuoto per usare il
                  testo standard, oppure premi &ldquo;Parti dal testo
                  standard&rdquo; per modificarlo. Il testo visto da ciascun
                  firmatario viene conservato con i suoi dati.
                </p>
              </div>
              <Field className="gap-2 text-sm">
                <FieldLabel
                  className="text-[0.8125rem] font-semibold text-(--secondary)"
                  htmlFor="consent-disclosure"
                >
                  Testo dell&apos;informativa
                </FieldLabel>
                <Textarea
                  aria-describedby="consent-disclosure-description"
                  aria-invalid={errors.consentDisclosure ? true : undefined}
                  className={
                    errors.consentDisclosure
                      ? "min-h-48 border-(--danger)"
                      : "min-h-48"
                  }
                  disabled={isSaving}
                  id="consent-disclosure"
                  maxLength={6000}
                  name="consent-disclosure"
                  onChange={(event) => setConsentDisclosure(event.target.value)}
                  placeholder="Testo standard"
                  value={values.consentDisclosure}
                />
                {errors.consentDisclosure ? (
                  <FieldError
                    className="text-xs font-semibold text-(--danger)"
                    id="consent-disclosure-description"
                  >
                    {errors.consentDisclosure}
                  </FieldError>
                ) : (
                  <FieldDescription
                    className="text-xs leading-5 text-(--tertiary)"
                    id="consent-disclosure-description"
                  >
                    Separa i paragrafi con una riga vuota. Inizia una riga con
                    ## e uno spazio per creare un titolo. Scrivi {"{sender}"}{" "}
                    dove va il nome del mittente e {"{contact}"} dove va
                    l&apos;indirizzo a cui scrivere.
                  </FieldDescription>
                )}
                <p className="text-xs leading-5 text-(--secondary)">
                  {CUSTOM_DISCLOSURE_LEGAL_NOTE}
                </p>
              </Field>
              <div className="flex flex-wrap gap-3">
                <ShellButton
                  disabled={isSaving}
                  onClick={() =>
                    setConsentDisclosure(values.defaultConsentDisclosure)
                  }
                  variant="secondary"
                >
                  Parti dal testo standard
                </ShellButton>
                {values.consentDisclosure.length > 0 ? (
                  <ShellButton
                    disabled={isSaving}
                    onClick={() => setConsentDisclosure("")}
                    variant="ghost"
                  >
                    Usa il testo standard
                  </ShellButton>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="space-y-5 border-t border-(--border) pt-8">
            <div className="space-y-2">
              <h3 className="text-lg font-extrabold tracking-[-0.02em] text-(--fg)">
                Per quanto tempo conservare i documenti completati
              </h3>
              <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
                Facoltativo. Dopo questo numero di giorni, una busta completata,
                rifiutata o annullata viene eliminata insieme al suo registro di
                controllo. Il mittente riceve un&apos;email 30 giorni prima.
                Lascia vuoto per conservarle finché qualcuno non le elimina.
                Molti documenti vanno conservati per anni: verifica gli obblighi
                che ti riguardano prima di impostarlo.
              </p>
            </div>
            <div className="max-w-xs">
              <FieldShell
                disabled={isSaving || values.part11Mode}
                error={errors.retentionDays}
                helper={
                  values.part11Mode
                    ? "Disattivato mentre la modalità Part 11 è attiva: questi documenti si eliminano solo manualmente."
                    : undefined
                }
                label="Giorni di conservazione"
                name="retention-days"
                onChange={handleChange("retentionDays")}
                placeholder="Conserva fino all'eliminazione"
                readOnly={false}
                value={values.retentionDays}
              />
            </div>
          </div>

          <ShellButton className="w-fit" loading={isSaving} type="submit">
            {isSaving
              ? "Salvataggio..."
              : "Salva impostazioni dell'organizzazione"}
          </ShellButton>
        </form>

        {isDisclosureNoticeOpen ? (
          <Dialog
            open
            onOpenChange={(open) => {
              if (!open) {
                setIsDisclosureNoticeOpen(false);
              }
            }}
          >
            <DialogContent
              className="max-h-[calc(100dvh-2rem)] max-w-lg overflow-y-auto sm:p-8"
              showCloseButton={false}
            >
              <DialogHeader className="space-y-3">
                <DialogTitle>{CUSTOM_DISCLOSURE_NOTICE.title}</DialogTitle>
                <DialogDescription asChild>
                  <div className="space-y-3 text-sm leading-6 text-(--secondary)">
                    {CUSTOM_DISCLOSURE_NOTICE.paragraphs.map((paragraph) => (
                      <p key={paragraph.text}>
                        {paragraph.lead ? (
                          <strong className="font-bold text-(--fg)">
                            {paragraph.lead}{" "}
                          </strong>
                        ) : null}
                        {paragraph.text}
                      </p>
                    ))}
                  </div>
                </DialogDescription>
              </DialogHeader>
              <DialogFooter className="gap-3 sm:justify-end">
                <ShellButton
                  onClick={() => setIsDisclosureNoticeOpen(false)}
                  variant="secondary"
                >
                  Annulla
                </ShellButton>
                <ShellButton onClick={() => void saveSettings(true)}>
                  {CUSTOM_DISCLOSURE_NOTICE.agree}
                </ShellButton>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        ) : null}

        <EmailSetupPanel key={emailRevision} />

        {/* The hosted service's accounts are strangers to each other, not
            one organization, so it has no list of them here. */}
        {!values.hosted ? <PeoplePanel part11Mode={values.part11Mode} /> : null}

        {!values.hosted ? <TeamsPanel /> : null}

        {!values.hosted ? (
          <SecurityPanel
            initialRequireTwoFactor={values.requireTwoFactor}
            initialSessionIdleMinutes={values.sessionIdleMinutes}
            initialSessionMaxHours={values.sessionMaxHours}
          />
        ) : null}

        {!values.hosted ? (
          <Part11Panel initialEnabled={values.part11Mode} />
        ) : null}

        {!values.hosted ? <ApiKeysPanel /> : null}

        {!values.hosted ? <WebhooksPanel /> : null}

        {!values.hosted ? <EmbeddingPanel /> : null}

        <SignerDataPanel />
      </div>
    </section>
  );
}

async function fetchEmailStatus(
  signal: AbortSignal,
): Promise<{ error: string; status: null } | { status: EmailStatus }> {
  const response = await fetch("/api/admin/email", { signal });
  const payload = (await response.json().catch(() => null)) as EmailResponse;

  if (!response.ok || !payload?.status) {
    return { error: payload?.error ?? GENERIC_ERROR_MESSAGE, status: null };
  }

  return { status: payload.status };
}

function EmailSetupPanel() {
  const [status, setStatus] = useState<EmailStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<EmailAction | null>(null);
  const [testResult, setTestResult] = useState<Feedback>(null);

  useEffect(() => {
    const controller = new AbortController();

    fetchEmailStatus(controller.signal)
      .then((result) => {
        if (result.status) {
          setLoadError(null);
          setStatus(result.status);
        } else {
          setLoadError(result.error);
        }
      })
      .catch((error: unknown) => {
        // Leaving the page cancels the request; that is not a failure.
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          setLoadError(GENERIC_ERROR_MESSAGE);
        }
      });

    return () => controller.abort();
  }, []);

  async function runAction(action: EmailAction) {
    if (pendingAction) {
      return;
    }

    setPendingAction(action);
    setTestResult(null);

    try {
      const response = await fetch("/api/admin/email", {
        body: JSON.stringify({ action }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      const payload = (await response
        .json()
        .catch(() => null)) as EmailResponse;

      if (payload?.status) {
        setLoadError(null);
        setStatus(payload.status);
      }

      if (payload?.test) {
        setTestResult(
          payload.test.sent
            ? {
                message: `Email di prova inviata a ${payload.test.to}. Controlla quella casella.`,
                tone: "success",
              }
            : { message: payload.test.message, tone: "error" },
        );
      } else if (!response.ok) {
        setLoadError(payload?.error ?? GENERIC_ERROR_MESSAGE);
      }
    } catch {
      setLoadError(GENERIC_ERROR_MESSAGE);
    } finally {
      setPendingAction(null);
    }
  }

  const summary = status ? describeEmailStatus(status) : null;
  const canSendTest =
    status !== null &&
    status.state !== "missing_key" &&
    status.state !== "capture" &&
    status.state !== "capture_refused";

  return (
    <div className="space-y-5 border-t border-(--border) pt-8" id="email-setup">
      <h3 className="text-lg font-extrabold tracking-[-0.02em] text-(--fg)">
        Configurazione email
      </h3>

      {loadError ? (
        <p className="notice notice-danger" role="alert">
          {loadError}
        </p>
      ) : null}

      {!summary ? (
        loadError ? null : (
          <p className="text-sm text-(--secondary)">
            Verifica dell&apos;email…
          </p>
        )
      ) : (
        <div
          className={`space-y-2 rounded-2xl px-5 py-4 ${
            summary.ready ? "bg-(--success-soft)" : "bg-(--surface)"
          }`}
          data-email-state={status?.state}
        >
          <p className="text-sm font-bold text-(--fg)">{summary.title}</p>
          {summary.lines.map((line) => (
            <p className="text-sm leading-6 text-(--secondary)" key={line}>
              {line}
            </p>
          ))}
          {summary.steps ? (
            <ol className="list-decimal space-y-2 pl-5 text-sm leading-6 text-(--secondary) marker:font-semibold marker:text-(--fg)">
              {summary.steps.map((step) => (
                <li key={step.text}>
                  {step.text}
                  {step.link ? (
                    <>
                      {" "}
                      <a
                        className="font-semibold text-(--accent-ink) underline underline-offset-4"
                        href={step.link.href}
                        rel="noreferrer"
                        target="_blank"
                      >
                        {step.link.label}
                      </a>
                    </>
                  ) : null}
                </li>
              ))}
            </ol>
          ) : null}
        </div>
      )}

      {status?.state === "domain_pending" ? (
        <DnsRecordsTable domain={status.domain} records={status.records} />
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        {status?.state === "domain_missing" ? (
          <ShellButton
            disabled={pendingAction !== null}
            loading={pendingAction === "add_domain"}
            onClick={() => void runAction("add_domain")}
          >
            {pendingAction === "add_domain"
              ? "Aggiunta..."
              : `Configura ${status.domain}`}
          </ShellButton>
        ) : null}
        {status?.state === "domain_pending" ? (
          <ShellButton
            disabled={pendingAction !== null}
            loading={pendingAction === "recheck"}
            onClick={() => void runAction("recheck")}
          >
            {pendingAction === "recheck"
              ? "Verifica in corso..."
              : "Verifica record DNS"}
          </ShellButton>
        ) : null}
        {canSendTest ? (
          <ShellButton
            disabled={pendingAction !== null}
            loading={pendingAction === "send_test"}
            onClick={() => void runAction("send_test")}
            variant="secondary"
          >
            {pendingAction === "send_test"
              ? "Invio..."
              : "Inviami un'email di prova"}
          </ShellButton>
        ) : null}
        {status?.state === "restricted_key" ||
        status?.state === "error" ||
        status?.state === "test_sender" ? (
          <ShellButton href={RESEND_DOMAINS_URL} variant="ghost">
            Apri Resend
          </ShellButton>
        ) : null}
      </div>

      {testResult ? (
        <p
          className={`notice ${
            testResult.tone === "success" ? "notice-success" : "notice-danger"
          }`}
          role={testResult.tone === "error" ? "alert" : "status"}
        >
          {testResult.message}
        </p>
      ) : null}
    </div>
  );
}

type EmailStep = {
  link?: { href: string; label: string };
  text: string;
};

function describeEmailStatus(status: EmailStatus): {
  lines: string[];
  ready: boolean;
  steps?: EmailStep[];
  title: string;
} {
  switch (status.state) {
    case "capture":
      return {
        lines: [
          "Questa è una configurazione di sviluppo. Le email vengono salvate in una cartella su questa macchina invece di essere inviate.",
        ],
        ready: true,
        title: "Le email vengono catturate, non inviate",
      };
    case "capture_refused":
      return status.onVercel
        ? {
            lines: [
              "EMAIL_DRIVER=capture scarta tutte le email e non può essere usato in produzione, quindi questo sito si rifiuta di inviare qualsiasi cosa: niente conferme di registrazione e niente inviti alla firma.",
            ],
            ready: false,
            steps: [
              {
                text: "In questo progetto su Vercel, apri Settings, poi Environment Variables, e rimuovi EMAIL_DRIVER (oppure impostalo su resend).",
              },
              {
                link: {
                  href: RESEND_MARKETPLACE_URL,
                  label: "Resend nel Vercel Marketplace",
                },
                text: "Collega Resend e verifica che RESEND_API_KEY sia presente per Production.",
              },
              {
                text: "Apri Deployments, apri il menu ••• dell'ultimo deployment di Production e scegli Redeploy, poi ricarica questa pagina.",
              },
            ],
            title: "Impossibile inviare email con EMAIL_DRIVER=capture",
          }
        : {
            lines: [
              "EMAIL_DRIVER=capture scarta tutte le email e non può essere usato in produzione, quindi questo sito si rifiuta di inviare qualsiasi cosa: niente conferme di registrazione e niente inviti alla firma.",
            ],
            ready: false,
            steps: [
              {
                text: "Rimuovi EMAIL_DRIVER=capture dalle variabili d'ambiente dove gira questo sito (oppure imposta EMAIL_DRIVER=resend).",
              },
              {
                link: {
                  href: "https://resend.com/api-keys",
                  label: "Chiavi API di Resend",
                },
                text: "Configura un provider di invio impostando RESEND_API_KEY, se non è già impostata.",
              },
              { text: "Riavvia l'app, poi ricarica questa pagina." },
            ],
            title: "Impossibile inviare email con EMAIL_DRIVER=capture",
          };
    case "missing_key":
      return status.onVercel
        ? {
            lines: [
              "Questo sito non ha una chiave API di Resend, quindi non può inviare nulla: niente conferme di registrazione e niente inviti alla firma.",
            ],
            ready: false,
            steps: [
              {
                link: {
                  href: RESEND_MARKETPLACE_URL,
                  label: "Resend nel Vercel Marketplace",
                },
                text: "Apri Resend nel Vercel Marketplace. Scegli Install (oppure Connect Project se il tuo team ha già Resend) e collegalo a questo progetto.",
              },
              {
                text: "In questo progetto su Vercel, apri Settings, poi Environment Variables, e verifica che RESEND_API_KEY sia presente per Production.",
              },
              {
                text: "Apri Deployments, apri il menu ••• dell'ultimo deployment di Production e scegli Redeploy. Le variabili d'ambiente arrivano solo ai deployment creati dopo la loro aggiunta, quindi un sito distribuito prima di collegare Resend resta senza chiave finché non viene distribuito di nuovo.",
              },
              {
                text: "Quando il nuovo deployment è pronto, ricarica questa pagina.",
              },
            ],
            title: "L'email non è collegata",
          }
        : {
            lines: [
              "Questo sito non ha una chiave API di Resend, quindi non può inviare nulla: niente conferme di registrazione e niente inviti alla firma.",
            ],
            ready: false,
            steps: [
              {
                link: {
                  href: "https://resend.com/api-keys",
                  label: "Chiavi API di Resend",
                },
                text: "Crea in Resend una chiave API con accesso completo, così questa pagina può aggiungere il tuo dominio e verificarne i record DNS.",
              },
              {
                text: "Impostala come variabile d'ambiente RESEND_API_KEY dove gira questo sito.",
              },
              { text: "Riavvia l'app, poi ricarica questa pagina." },
            ],
            title: "L'email non è collegata",
          };
    case "test_sender":
      return {
        lines: [
          `Le email partono dall'indirizzo di prova condiviso di Resend (${status.senderAddress}). Resend le consegna solo al titolare dell'account Resend, quindi firmatari e nuovi utenti non riceveranno ancora nulla.`,
          'Inserisci un indirizzo del tuo dominio in "Invia email da" qui sopra e salva. I record DNS da aggiungere compariranno qui.',
        ],
        ready: false,
        title: "Per ora le email arrivano solo a te",
      };
    case "domain_missing":
      return {
        lines: [
          `${status.domain} non è ancora stato aggiunto al tuo account Resend. Configuralo qui per ottenere i record DNS che ne dimostrano la proprietà.`,
        ],
        ready: false,
        title: `${status.domain} deve essere configurato`,
      };
    case "domain_pending":
      return {
        lines: [
          `Aggiungi questi record dove gestisci il DNS di ${status.domain}, poi verificali. Le modifiche DNS possono richiedere alcuni minuti per essere visibili, a volte di più.`,
          ...(status.mayAlreadySend
            ? [
                "Resend ha verificato parte di questo dominio, quindi l'invio potrebbe già funzionare. Invia a te stesso un'email di prova per scoprirlo. Se arriva, l'email funziona.",
              ]
            : []),
        ],
        ready: false,
        title: `In attesa dei record DNS di ${status.domain}`,
      };
    case "restricted_key":
      return {
        lines: [
          `La chiave Resend di questo sito può solo inviare email, quindi non può verificare ${status.domain} da qui. Apri Resend per aggiungere il dominio e vederne i record DNS.`,
          "Fatto questo, invia a te stesso un'email di prova. Se arriva, l'email funziona.",
        ],
        ready: false,
        title: "Completa il dominio in Resend",
      };
    case "ready":
      return {
        lines: [
          `Le email vengono inviate da ${status.senderAddress} e ${status.domain} è verificato.`,
        ],
        ready: true,
        title: "L'email funziona",
      };
    case "error":
      return {
        lines: [
          `Impossibile interrogare Resend sull'email di questo sito: ${status.message}`,
        ],
        ready: false,
        title: "Impossibile verificare l'email",
      };
  }
}

function DnsRecordsTable({
  domain,
  records,
}: {
  domain: string;
  records: readonly EmailDnsRecord[];
}) {
  if (records.length === 0) {
    return (
      <p className="text-sm leading-6 text-(--secondary)">
        Resend non ha elencato alcun record per {domain}. Apri Resend per
        vederli.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-2xl border border-(--border)">
      <table className="w-full min-w-[640px] border-collapse text-left text-sm">
        <caption className="sr-only">
          Record DNS da aggiungere per {domain}
        </caption>
        <thead>
          <tr className="border-b border-(--border) bg-(--surface) text-xs text-(--tertiary)">
            <th className="px-4 py-3 font-semibold" scope="col">
              Tipo
            </th>
            <th className="px-4 py-3 font-semibold" scope="col">
              Nome
            </th>
            <th className="px-4 py-3 font-semibold" scope="col">
              Valore
            </th>
            <th className="px-4 py-3 font-semibold" scope="col">
              Stato
            </th>
          </tr>
        </thead>
        <tbody>
          {records.map((record) => (
            <tr
              className="border-b border-(--border) align-top last:border-b-0"
              key={`${record.type}-${record.name}-${record.value}`}
            >
              <td className="px-4 py-3 font-semibold text-(--fg)">
                {record.type}
                {record.priority !== null ? (
                  <span className="block text-xs font-normal text-(--tertiary)">
                    Priorità {record.priority}
                  </span>
                ) : null}
              </td>
              <td className="px-4 py-3 font-mono text-[0.8rem] break-all text-(--fg)">
                {record.name}
              </td>
              <td className="px-4 py-3 font-mono text-[0.8rem] break-all text-(--fg)">
                {record.value}
              </td>
              <td className="px-4 py-3 text-(--secondary)">
                {record.status === "verified"
                  ? "Trovato"
                  : "Non ancora trovato"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
