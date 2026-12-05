"use client";

import { useRouter } from "next/navigation";
import {
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from "react";

import { Brand } from "@/components/layout/brand";
import { PublicLegalFooter } from "@/components/layout/public-legal-links";
import { FieldShell, ShellButton } from "@/components/shared/form-shell";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth/client";
import { cn } from "@/lib/cn";
import {
  buildSenderAddress,
  DEFAULT_SENDER_LOCAL_PART,
  DEFAULT_SENDING_SUBDOMAIN,
  joinSendingDomain,
  normalizeSubdomain,
  readResendEmailDomain,
  suggestSendingRootDomain,
  type SenderAddressParts,
} from "@/lib/sending-domain";
import type { SetupFieldName, SetupView } from "@/lib/setup";
import { getEmailDomain, suggestSignupPolicy } from "@/lib/signup-policy";

export type SetupShellView =
  | Exclude<SetupView, { view: "complete" }>
  | { view: "complete" }
  | { view: "no_database" };

type SetupShellProps = {
  hosted: boolean;
  onVercel: boolean;
  /**
   * A support address setup does not ask for, because SUPPORT_EMAIL sets it
   * or one is saved already. Its domain helps guess the sending domain.
   */
  knownSupportAddress: string | null;
  /** RESEND_EMAIL_DOMAIN, set by the Resend integration on Vercel. */
  resendDomain: string | null;
  /** The host this site answers on, used to guess the sending domain. */
  siteHost: string | null;
  view: SetupShellView;
};

type SetupValues = Record<SetupFieldName, string>;
type SetupErrors = Partial<Record<SetupFieldName, string>>;

type SetupResponse = {
  error?: string;
  fieldErrors?: SetupErrors;
  redirectTo?: string;
} | null;

const GENERIC_ERROR_MESSAGE =
  "Non è stato possibile completare la configurazione. Riprova.";

const emptyValues: SetupValues = {
  email: "",
  fullName: "",
  organizationName: "",
  password: "",
  senderAddress: "",
  setupToken: "",
  supportAddress: "",
};

export function SetupShell({
  hosted,
  knownSupportAddress,
  onVercel,
  resendDomain,
  siteHost,
  view,
}: SetupShellProps) {
  return (
    <div className="flex min-h-screen flex-col">
      <header>
        <div className="page-width flex items-center justify-between gap-4 py-4">
          <Brand href="/setup" />
          <span className="pill pill-accent">Configurazione</span>
        </div>
      </header>

      <main className="page-width flex flex-1 items-start justify-center py-8 sm:py-14">
        <div className="flex w-full justify-center" data-animate="enter">
          <section className="panel w-full max-w-[520px] p-8 sm:p-10">
            <SetupContent
              hosted={hosted}
              knownSupportAddress={knownSupportAddress}
              onVercel={onVercel}
              resendDomain={resendDomain}
              siteHost={siteHost}
              view={view}
            />
          </section>
        </div>
      </main>

      <PublicLegalFooter />
    </div>
  );
}

function SetupContent({
  hosted,
  knownSupportAddress,
  onVercel,
  resendDomain,
  siteHost,
  view,
}: SetupShellProps) {
  if (view.view === "no_database") {
    return (
      <SetupNotice title="Collega un database">
        <p>
          Questo sito non ha ancora un database, quindi non c&apos;è un posto in
          cui conservare account o documenti.
        </p>
        {onVercel ? (
          <p>
            In Vercel, apri la scheda Storage di questo progetto, aggiungi un
            database Neon Postgres e collegalo al progetto. Poi esegui di nuovo
            il deploy e ricarica questa pagina.
          </p>
        ) : (
          <p>
            Imposta la variabile d&apos;ambiente DATABASE_URL su un database
            Postgres, esegui <code>npm run db:migrate</code>, riavvia l&apos;app
            e ricarica questa pagina.
          </p>
        )}
      </SetupNotice>
    );
  }

  if (view.view === "unmigrated") {
    return (
      <SetupNotice title="Il database non è pronto">
        <p>
          Il database è collegato, ma le sue tabelle non sono state create o
          provengono da una versione precedente.
        </p>
        {onVercel ? (
          <p>
            Esegui di nuovo il deploy di questo progetto. Le tabelle vengono
            create durante un deploy di produzione. Poi ricarica questa pagina.
          </p>
        ) : (
          <p>
            Esegui <code>npm run db:migrate</code>, riavvia l&apos;app e
            ricarica questa pagina.
          </p>
        )}
      </SetupNotice>
    );
  }

  if (view.view === "claim") {
    if (!view.tokenConfigured) {
      return (
        <SetupNotice title="Scegli un amministratore">
          <p>
            Questo sito ha già degli account ma nessun amministratore. Per
            sceglierne uno, imposta la variabile d&apos;ambiente SETUP_TOKEN su
            un valore segreto a tua scelta, esegui di nuovo il deploy e torna su
            questa pagina.
          </p>
          <p>
            Il token viene richiesto qui, così solo chi controlla il deploy può
            diventare amministratore.
          </p>
        </SetupNotice>
      );
    }

    if (!view.signedInEmail) {
      return (
        <SetupNotice title="Scegli un amministratore">
          <p>
            Questo sito ha già degli account ma nessun amministratore. Accedi
            con l&apos;account che deve diventare amministratore, poi apri di
            nuovo questa pagina.
          </p>
          <ShellButton className="w-full" href="/login" variant="primary">
            Vai all&apos;accesso
          </ShellButton>
        </SetupNotice>
      );
    }
  }

  if (view.view === "complete") {
    return null;
  }

  return (
    <SetupForm
      hosted={hosted}
      knownSupportAddress={knownSupportAddress}
      resendDomain={resendDomain}
      siteHost={siteHost}
      view={view}
    />
  );
}

function SetupNotice({
  children,
  title,
}: {
  children: ReactNode;
  title: string;
}) {
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <h1 className="text-[clamp(1.875rem,4.5vw,2.375rem)] font-extrabold leading-[1.08] tracking-[-0.035em] text-(--fg)">
          {title}
        </h1>
      </div>
      <div className="space-y-4 text-sm leading-6 text-muted-foreground [&_code]:rounded-md [&_code]:bg-(--surface) [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.8125rem] [&_code]:text-(--fg)">
        {children}
      </div>
    </div>
  );
}

function describeSignupStart(email: string, hosted: boolean): string | null {
  if (hosted) {
    return null;
  }

  if (!getEmailDomain(email)) {
    return null;
  }

  const policy = suggestSignupPolicy(email);

  if (policy.signupMode === "domains") {
    return `Anche altre persone con un indirizzo @${policy.allowedEmailDomains[0]} potranno creare un account. Puoi modificarlo in Impostazioni.`;
  }

  return "All'inizio avrai un account solo tu. Puoi consentire l'accesso ad altre persone da Impostazioni.";
}

type SenderErrors = Partial<Record<keyof SenderAddressParts, string>>;

function SetupForm({
  hosted,
  knownSupportAddress,
  resendDomain,
  siteHost,
  view,
}: {
  hosted: boolean;
  knownSupportAddress: string | null;
  resendDomain: string | null;
  siteHost: string | null;
  view: Extract<SetupShellView, { view: "claim" | "create" }>;
}) {
  const [values, setValues] = useState<SetupValues>(emptyValues);
  // The domain the Resend integration set up comes first. Without one,
  // until the administrator types a domain of their own, it follows what
  // setup can tell from the site's address and the emails typed above.
  const [integrationSender] = useState(() =>
    readResendEmailDomain(resendDomain),
  );
  const [sender, setSender] = useState<SenderAddressParts>(
    () =>
      integrationSender ?? {
        localPart: DEFAULT_SENDER_LOCAL_PART,
        rootDomain: "",
        subdomain: DEFAULT_SENDING_SUBDOMAIN,
      },
  );
  const [rootDomainEdited, setRootDomainEdited] = useState(
    integrationSender !== null,
  );
  const [senderErrors, setSenderErrors] = useState<SenderErrors>({});
  const [errors, setErrors] = useState<SetupErrors>({});
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSwitchingAccount, setIsSwitchingAccount] = useState(false);
  const router = useRouter();
  const isCreate = view.view === "create";
  const requiresToken = isCreate ? view.requiresToken : true;
  const asksForSender = isCreate && !view.senderAddressFromEnv;
  const asksForSupport = view.asksForSupportAddress;
  const suggestedRootDomain = asksForSender
    ? suggestSendingRootDomain({
        emails: [values.email, values.supportAddress, knownSupportAddress],
        siteHost,
      })
    : null;
  const senderParts: SenderAddressParts = {
    ...sender,
    rootDomain: rootDomainEdited
      ? sender.rootDomain
      : (suggestedRootDomain ?? ""),
  };

  function handleSenderChange(field: keyof SenderAddressParts) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      const nextValue = event.target.value;

      if (field === "rootDomain") {
        setRootDomainEdited(true);
      }

      setSender((current) => ({ ...current, [field]: nextValue }));
      setSenderErrors((current) => ({ ...current, [field]: undefined }));
      setErrors((current) => ({ ...current, senderAddress: undefined }));
      setBannerMessage(null);
    };
  }

  async function handleSwitchAccount() {
    if (isSwitchingAccount) {
      return;
    }

    setIsSwitchingAccount(true);

    // The login page sends anyone who is signed in on to the dashboard, so
    // the current session has to end before it will show its form.
    await authClient.signOut().catch(() => undefined);
    router.push("/login");
  }

  function handleChange(field: SetupFieldName) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      const nextValue = event.target.value;

      setValues((currentValues) => ({ ...currentValues, [field]: nextValue }));
      setErrors((currentErrors) => ({ ...currentErrors, [field]: undefined }));
      setBannerMessage(null);
    };
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSubmitting) {
      return;
    }

    setBannerMessage(null);
    setErrors({});
    setSenderErrors({});

    const builtSender = asksForSender
      ? buildSenderAddress(senderParts)
      : { address: null, error: null };

    if (builtSender.error) {
      setSenderErrors({ [builtSender.error.field]: builtSender.error.message });
      setBannerMessage(
        "Controlla l'indirizzo da cui questo sito invia le email.",
      );
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await fetch("/api/setup", {
        body: JSON.stringify({
          organizationName: values.organizationName,
          setupToken: requiresToken ? values.setupToken : undefined,
          supportAddress: asksForSupport ? values.supportAddress : undefined,
          ...(isCreate
            ? {
                email: values.email,
                fullName: values.fullName,
                password: values.password,
                senderAddress: builtSender.address ?? undefined,
              }
            : {}),
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      const payload = (await response
        .json()
        .catch(() => null)) as SetupResponse;

      if (!response.ok) {
        setErrors(payload?.fieldErrors ?? {});
        setBannerMessage(payload?.error ?? GENERIC_ERROR_MESSAGE);
        setIsSubmitting(false);
        return;
      }

      // A full page load, so the app starts again with the new session and
      // the organization's name.
      window.location.assign(payload?.redirectTo ?? "/dashboard");
    } catch {
      setBannerMessage(GENERIC_ERROR_MESSAGE);
      setIsSubmitting(false);
    }
  }

  const signupStart = isCreate
    ? describeSignupStart(values.email, hosted)
    : null;

  return (
    <div className="space-y-7">
      <div className="space-y-2">
        <h1 className="text-[clamp(1.875rem,4.5vw,2.375rem)] font-extrabold leading-[1.08] tracking-[-0.035em] text-(--fg)">
          {isCreate ? "Configura il tuo sito" : "Scegli un amministratore"}
        </h1>
        <p className="pt-1 text-sm leading-6 text-muted-foreground">
          {isCreate
            ? "Sei la prima persona qui. L'account che crei ora è l'amministratore: potrà modificare queste impostazioni in seguito e decidere chi altro può registrarsi."
            : `Hai eseguito l'accesso come ${view.signedInEmail ?? ""}. Questo account diventerà l'amministratore, che decide chi può registrarsi e come vengono inviate le email.`}
        </p>
      </div>

      {bannerMessage ? (
        <p className="notice notice-danger" role="alert">
          {bannerMessage}
        </p>
      ) : null}

      <form className="space-y-5" noValidate onSubmit={handleSubmit}>
        <FieldShell
          autoComplete="organization"
          disabled={isSubmitting}
          error={errors.organizationName}
          helper="Mostrato nell'intestazione e in ogni email inviata da questo sito."
          label="Nome dell'organizzazione"
          name="setup-organization-name"
          onChange={handleChange("organizationName")}
          placeholder="Acme Corp"
          readOnly={false}
          value={values.organizationName}
        />

        {asksForSupport ? (
          <FieldShell
            autoComplete="off"
            disabled={isSubmitting}
            error={errors.supportAddress}
            helper="I firmatari e chi ha un account scrivono qui per ricevere assistenza, e qui arrivano le risposte alle email di questo sito. Puoi modificarlo in Impostazioni."
            ignorePasswordManagers
            label="Email di assistenza"
            name="setup-support-address"
            onChange={handleChange("supportAddress")}
            placeholder="help@acmecorp.com"
            readOnly={false}
            type="email"
            value={values.supportAddress}
          />
        ) : null}

        {isCreate ? (
          <>
            <FieldShell
              autoComplete="name"
              disabled={isSubmitting}
              error={errors.fullName}
              label="Il tuo nome"
              name="setup-full-name"
              onChange={handleChange("fullName")}
              placeholder="Maria Rossi"
              readOnly={false}
              value={values.fullName}
            />
            <FieldShell
              // "username" tells password managers this is the login the
              // new password belongs to, so they save the two together.
              autoComplete="username"
              disabled={isSubmitting}
              error={errors.email}
              helper={signupStart ?? undefined}
              label="La tua email"
              name="setup-email"
              onChange={handleChange("email")}
              placeholder="jane@acmecorp.com"
              readOnly={false}
              type="email"
              value={values.email}
            />
            <FieldShell
              autoComplete="new-password"
              disabled={isSubmitting}
              error={errors.password}
              helper="Da 15 a 128 caratteri. Lascia che sia il tuo gestore di password a crearne una."
              label="Password"
              // No maxLength: the browser would cut a longer password short
              // without a word, and the account would get a password other
              // than the one typed. Setup refuses one over 128 instead.
              minLength={15}
              name="setup-password"
              passwordRules="minlength: 20; maxlength: 64; required: lower; required: upper; required: digit; allowed: [-_.!@#$%^&*];"
              onChange={handleChange("password")}
              placeholder="Inserisci una password"
              readOnly={false}
              type="password"
              value={values.password}
            />
          </>
        ) : null}

        {asksForSender ? (
          <SenderFields
            disabled={isSubmitting}
            errors={senderErrors}
            onChange={handleSenderChange}
            parts={senderParts}
            serverError={errors.senderAddress}
            source={
              integrationSender &&
              sender.rootDomain === integrationSender.rootDomain
                ? "integration"
                : !rootDomainEdited && suggestedRootDomain !== null
                  ? "guess"
                  : null
            }
          />
        ) : null}

        {requiresToken ? (
          <FieldShell
            autoComplete="off"
            disabled={isSubmitting}
            error={errors.setupToken}
            helper="Il valore della variabile d'ambiente SETUP_TOKEN di questo deploy."
            // Not a password of the account being made, so a password
            // manager should neither fill nor save it.
            ignorePasswordManagers
            label="Token di configurazione"
            name="setup-token"
            onChange={handleChange("setupToken")}
            readOnly={false}
            type="password"
            value={values.setupToken}
          />
        ) : null}

        <ShellButton
          className="w-full"
          disabled={isSubmitting}
          loading={isSubmitting}
          type="submit"
          variant="primary"
        >
          {isSubmitting
            ? "Configurazione in corso..."
            : isCreate
              ? "Completa la configurazione"
              : "Diventa amministratore"}
        </ShellButton>
      </form>

      {!isCreate ? (
        <p className="border-t border-(--border) pt-5 text-sm text-(--secondary)">
          Non è l&apos;account giusto?{" "}
          <button
            className="cursor-pointer font-bold text-(--accent-ink) underline-offset-4 hover:underline disabled:cursor-default disabled:opacity-60"
            disabled={isSwitchingAccount}
            onClick={handleSwitchAccount}
            type="button"
          >
            Accedi con un altro account
          </button>
        </p>
      ) : null}
    </div>
  );
}

const senderLabelClass = "text-[0.8125rem] font-semibold text-(--secondary)";
const senderHelperClass = "text-xs leading-5 text-(--tertiary)";
const senderErrorClass = "text-xs font-semibold text-(--danger)";

// The address this site sends from, asked for as its parts: the
// organization's domain (filled in when setup can tell it), a subdomain in
// front of it ("sign" unless changed) and the name before the @. Together
// they read as notifications@sign.acmecorp.com.
function SenderFields({
  disabled,
  errors,
  onChange,
  parts,
  serverError,
  source,
}: {
  disabled: boolean;
  errors: SenderErrors;
  onChange: (
    field: keyof SenderAddressParts,
  ) => (event: ChangeEvent<HTMLInputElement>) => void;
  parts: SenderAddressParts;
  serverError?: string;
  /** Where the domain shown came from, if setup filled it in. */
  source: "guess" | "integration" | null;
}) {
  const built = buildSenderAddress(parts);
  const rootDomain = parts.rootDomain.trim().toLowerCase();
  // The same tidying the saved address gets, so the preview matches it.
  const subdomain = normalizeSubdomain(parts.subdomain) ?? "";
  const sendingDomain = rootDomain
    ? joinSendingDomain(rootDomain, subdomain)
    : null;
  const rootError = errors.rootDomain ?? serverError;
  const passwordManagerIgnore = {
    "data-1p-ignore": "true",
    "data-lpignore": "true",
  };

  return (
    <fieldset className="space-y-4 rounded-2xl border border-(--border) p-4 sm:p-5">
      <legend className="px-1 text-sm font-bold text-(--fg)">
        Invia email da
      </legend>
      <p className={senderHelperClass}>
        Facoltativo. Le email vengono inviate tramite Resend da un dominio di
        proprietà della tua organizzazione. Lascia vuoto il dominio per decidere
        più tardi in Impostazioni.
      </p>

      <div className="space-y-2 text-sm">
        <label className={senderLabelClass} htmlFor="setup-sender-domain">
          Il tuo dominio
        </label>
        <Input
          aria-describedby="setup-sender-domain-description"
          aria-invalid={rootError ? true : undefined}
          autoComplete="off"
          className={rootError ? "border-(--danger)" : undefined}
          disabled={disabled}
          id="setup-sender-domain"
          inputMode="url"
          name="setup-sender-domain"
          onChange={onChange("rootDomain")}
          placeholder="acmecorp.com"
          spellCheck={false}
          value={parts.rootDomain}
          {...passwordManagerIgnore}
        />
        <p
          className={rootError ? senderErrorClass : senderHelperClass}
          id="setup-sender-domain-description"
        >
          {rootError ??
            (source === "integration"
              ? "Il dominio con cui è stata configurata l'integrazione Resend su Vercel."
              : source === "guess"
                ? "Compilato in base all'indirizzo di questo sito e alle email inserite sopra. Modificalo se la tua organizzazione usa un altro dominio."
                : "Il dominio usato dall'email della tua organizzazione, ad esempio acmecorp.com.")}
        </p>
      </div>

      <div className="space-y-2 text-sm">
        <label className={senderLabelClass} htmlFor="setup-sender-subdomain">
          Sottodominio
        </label>
        <div className="flex items-center gap-2">
          <Input
            aria-describedby="setup-sender-subdomain-description"
            aria-invalid={errors.subdomain ? true : undefined}
            autoComplete="off"
            className={cn(
              "w-40 flex-none",
              errors.subdomain ? "border-(--danger)" : "",
            )}
            disabled={disabled}
            id="setup-sender-subdomain"
            name="setup-sender-subdomain"
            onChange={onChange("subdomain")}
            placeholder="nessuno"
            spellCheck={false}
            value={parts.subdomain}
            {...passwordManagerIgnore}
          />
          <span className="min-w-0 truncate text-sm text-(--secondary)">
            .{rootDomain || "acmecorp.com"}
          </span>
        </div>
        <p
          className={errors.subdomain ? senderErrorClass : senderHelperClass}
          id="setup-sender-subdomain-description"
        >
          {errors.subdomain ??
            (subdomain
              ? `Consigliato. Le email partono da ${sendingDomain ?? `${subdomain}.acmecorp.com`}, così i record DNS e la reputazione di invio restano separati dalla tua email di tutti i giorni. Svuota il campo per inviare direttamente da ${rootDomain || "il dominio"}.`
              : `Le email partiranno direttamente da ${rootDomain || "il dominio"}. Un sottodominio come ${DEFAULT_SENDING_SUBDOMAIN} le tiene separate dalla tua email di tutti i giorni.`)}
        </p>
      </div>

      <div className="space-y-2 text-sm">
        <label className={senderLabelClass} htmlFor="setup-sender-local-part">
          Indirizzo
        </label>
        <div className="flex items-center gap-2">
          <Input
            aria-describedby="setup-sender-local-part-description"
            aria-invalid={errors.localPart ? true : undefined}
            autoComplete="off"
            className={cn(
              "w-40 flex-none",
              errors.localPart ? "border-(--danger)" : "",
            )}
            disabled={disabled}
            id="setup-sender-local-part"
            name="setup-sender-local-part"
            onChange={onChange("localPart")}
            spellCheck={false}
            value={parts.localPart}
            {...passwordManagerIgnore}
          />
          <span className="min-w-0 truncate text-sm text-(--secondary)">
            @{sendingDomain ?? "acmecorp.com"}
          </span>
        </div>
        <p
          className={errors.localPart ? senderErrorClass : senderHelperClass}
          id="setup-sender-local-part-description"
        >
          {errors.localPart ??
            "Nessuno deve leggere questa casella: le risposte vanno all'email di assistenza."}
        </p>
      </div>

      {built.address ? (
        <p className="rounded-xl bg-(--surface) px-4 py-3 text-xs leading-5 text-(--secondary)">
          Le email partiranno da{" "}
          <strong className="font-semibold text-(--fg)">{built.address}</strong>
          . Se Resend è collegato, la configurazione vi aggiunge
          {built.sendingDomain} e la schermata successiva elenca i record DNS da
          aggiungere dove gestisci il tuo dominio.
        </p>
      ) : null}
    </fieldset>
  );
}
