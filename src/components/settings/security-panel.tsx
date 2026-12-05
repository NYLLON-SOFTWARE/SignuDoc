"use client";

import { useEffect, useState } from "react";

import type { SystemAuditEvent } from "@/lib/services/system-audit";
import {
  SESSION_IDLE_CHOICES,
  SESSION_MAX_HOURS_CHOICES,
} from "@/lib/session-choices";

// Sign-in security and the install's own audit trail. Administrators only.

const GENERIC_ERROR_MESSAGE = "Si è verificato un errore. Riprova.";

type AuditResponse = {
  chain?:
    | { events: number; ok: true }
    | { brokenAtSequence: number; events: number; ok: false };
  error?: string;
  events?: SystemAuditEvent[];
} | null;

const EVENT_LABELS: Record<SystemAuditEvent["event"], string> = {
  account_closure_requested: "Chiusura dell'account richiesta",
  account_deleted: "Account eliminato",
  api_key_created: "Chiave API creata",
  api_key_revoked: "Chiave API revocata",
  email_domain_changed: "Dominio email modificato",
  embed_origin_added: "Sito autorizzato a incorporare la firma",
  embed_origin_removed: "Sito non più autorizzato a incorporare la firma",
  envelope_deleted: "Busta completata eliminata",
  envelope_deletion_cancelled: "Eliminazione della busta annullata",
  envelope_deletion_scheduled: "Eliminazione della busta pianificata",
  envelope_file_downloaded: "File di un altro membro scaricato",
  identity_verification_revoked: "Conferma dell'identità revocata",
  identity_verified: "Identità confermata",
  logo_changed: "Logo modificato",
  part11_mode_changed: "Modalità Part 11 modificata",
  password_changed: "Password modificata",
  password_reset: "Password reimpostata tramite link via email",
  reauthentication_failed: "Password errata durante la firma",
  role_changed: "Ruolo modificato",
  settings_changed: "Impostazioni modificate",
  sign_in_failed: "Accesso non riuscito",
  sign_in_locked: "Accesso bloccato dopo password errate",
  sign_in_succeeded: "Accesso effettuato",
  sessions_revoked: "Disconnessione da tutti i dispositivi",
  signed_out: "Disconnessione",
  signing_locked: "Firma bloccata",
  signing_unlocked: "Firma sbloccata",
  team_created: "Team creato",
  team_deleted: "Team eliminato",
  team_member_added: "Aggiunto a un team",
  team_member_removed: "Rimosso da un team",
  team_updated: "Team modificato",
  two_factor_backup_codes_regenerated: "Nuovi codici di backup generati",
  two_factor_disabled: "Verifica in due passaggi disattivata",
  two_factor_enabled: "Verifica in due passaggi attivata",
  two_factor_requirement_changed:
    "Obbligo di verifica in due passaggi modificato",
  two_factor_reset: "Verifica in due passaggi reimpostata da un amministratore",
  webhook_endpoint_changed: "Endpoint webhook modificato",
  webhook_endpoint_created: "Endpoint webhook aggiunto",
  webhook_endpoint_deleted: "Endpoint webhook rimosso",
};

const SIGN_IN_FAILURE_REASONS: Record<string, string> = {
  ACCOUNT_TEMPORARILY_LOCKED: "secondo passaggio bloccato dopo codici errati",
  EMAIL_NOT_VERIFIED: "indirizzo email non ancora confermato",
  INVALID_BACKUP_CODE: "codice di backup errato",
  INVALID_CODE: "codice dell'app di autenticazione errato",
  INVALID_EMAIL_OR_PASSWORD: "email o password errata",
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: "troppi codici errati, disconnesso",
};

function describeEvent(event: SystemAuditEvent): string {
  const metadata = event.metadata ?? {};
  const target =
    typeof metadata.targetName === "string"
      ? `${metadata.targetName}${typeof metadata.targetEmail === "string" ? ` <${metadata.targetEmail}>` : ""}`
      : null;

  switch (event.event) {
    case "part11_mode_changed":
    case "two_factor_requirement_changed":
      return metadata.to === true ? "Attivato" : "Disattivato";
    case "role_changed":
      return `${target ?? "Account"}: da ${String(metadata.from)} a ${String(metadata.to)}`;
    case "settings_changed":
      return typeof metadata.changes === "object" && metadata.changes
        ? Object.keys(metadata.changes).join(", ")
        : "";
    case "identity_verified":
      return `${target ?? ""}${typeof metadata.note === "string" ? `: ${metadata.note}` : ""}`;
    case "reauthentication_failed":
    case "signing_locked":
      return typeof metadata.failedAttempts === "number"
        ? `${String(metadata.failedAttempts)} errori consecutivi`
        : "";
    case "sign_in_failed":
      return typeof metadata.reason === "string"
        ? (SIGN_IN_FAILURE_REASONS[metadata.reason] ?? metadata.reason)
        : "";
    case "sign_in_succeeded":
      return metadata.secondStep === "backup_code"
        ? "con un codice di backup"
        : metadata.secondStep === "authenticator"
          ? "con un codice dell'app di autenticazione"
          : "";
    case "logo_changed":
      return metadata.action === "removed" ? "Rimosso" : "Sostituito";
    case "email_domain_changed":
      return typeof metadata.domain === "string" ? metadata.domain : "";
    case "api_key_created":
    case "api_key_revoked":
      return [
        typeof metadata.name === "string" ? metadata.name : null,
        typeof metadata.prefix === "string" ? `${metadata.prefix}…` : null,
        metadata.reason === "role_removed"
          ? "il proprietario non è più amministratore"
          : null,
      ]
        .filter(Boolean)
        .join(", ");
    case "embed_origin_added":
    case "embed_origin_removed":
      return typeof metadata.origin === "string" ? metadata.origin : "";
    case "webhook_endpoint_created":
    case "webhook_endpoint_changed":
    case "webhook_endpoint_deleted":
      return [
        typeof metadata.url === "string" ? metadata.url : null,
        Array.isArray(metadata.events)
          ? `eventi: ${metadata.events.filter((type) => typeof type === "string").join(", ")}`
          : null,
        metadata.secretRotated === true ? "nuovo segreto di firma" : null,
        metadata.enabled === false
          ? "disattivato"
          : metadata.enabled === true
            ? "attivato"
            : null,
      ]
        .filter(Boolean)
        .join(", ");
    case "team_created":
    case "team_deleted":
    case "team_updated":
      return typeof metadata.teamName === "string" ? metadata.teamName : "";
    case "team_member_added":
    case "team_member_removed":
      return [
        typeof metadata.teamName === "string" ? metadata.teamName : null,
        target,
      ]
        .filter(Boolean)
        .join(": ");
    case "envelope_deleted":
      return [
        typeof metadata.title === "string" ? `"${metadata.title}"` : null,
        typeof metadata.status === "string" ? metadata.status : null,
        typeof metadata.reason === "string" ? metadata.reason : null,
        typeof metadata.ownerEmail === "string"
          ? `inviata da ${metadata.ownerEmail}`
          : null,
      ]
        .filter(Boolean)
        .join(", ");
    case "envelope_deletion_scheduled":
    case "envelope_deletion_cancelled":
      return [
        typeof metadata.title === "string" ? `"${metadata.title}"` : null,
        typeof metadata.deleteAfter === "number"
          ? `${event.event === "envelope_deletion_scheduled" ? "da eliminare" : "prevista"} il ${new Date(metadata.deleteAfter * 1000).toISOString().slice(0, 10)}`
          : null,
        typeof metadata.reason === "string" ? metadata.reason : null,
        typeof metadata.ownerEmail === "string"
          ? `inviata da ${metadata.ownerEmail}`
          : null,
      ]
        .filter(Boolean)
        .join(", ");
    case "envelope_file_downloaded":
      return [
        typeof metadata.file === "string"
          ? (downloadedFileLabels[metadata.file] ?? metadata.file)
          : null,
        typeof metadata.ownerEmail === "string"
          ? `inviata da ${metadata.ownerEmail}`
          : null,
      ]
        .filter(Boolean)
        .join(", ");
    default:
      return target ?? "";
  }
}

const downloadedFileLabels: Record<string, string> = {
  audit_trail: "registro di controllo",
  evidence: "certificato",
  original: "documento come inviato",
  signed: "PDF firmato",
};

function describeMinutes(minutes: number): string {
  return minutes < 60
    ? `${String(minutes)} minuti`
    : minutes === 60
      ? "1 ora"
      : `${String(minutes / 60)} ore`;
}

function describeHours(hours: number): string {
  return hours % 24 === 0
    ? hours === 24
      ? "1 giorno"
      : `${String(hours / 24)} giorni`
    : `${String(hours)} ore`;
}

export function SecurityPanel({
  initialRequireTwoFactor,
  initialSessionIdleMinutes,
  initialSessionMaxHours,
}: {
  initialRequireTwoFactor: boolean;
  initialSessionIdleMinutes: number | null;
  initialSessionMaxHours: number | null;
}) {
  const [requireTwoFactor, setRequireTwoFactor] = useState(
    initialRequireTwoFactor,
  );
  const [savedLimits, setSavedLimits] = useState({
    sessionIdleMinutes: initialSessionIdleMinutes,
    sessionMaxHours: initialSessionMaxHours,
  });
  const [limits, setLimits] = useState(savedLimits);
  const [limitsMessage, setLimitsMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [audit, setAudit] = useState<AuditResponse>(null);
  const [auditRevision, setAuditRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    fetch("/api/admin/audit", { signal: controller.signal })
      .then(async (response) => {
        const payload = (await response
          .json()
          .catch(() => null)) as AuditResponse;

        setAudit(
          response.ok
            ? payload
            : { error: payload?.error ?? GENERIC_ERROR_MESSAGE },
        );
      })
      .catch((loadError: unknown) => {
        if (!(
          loadError instanceof DOMException && loadError.name === "AbortError"
        )) {
          setAudit({ error: GENERIC_ERROR_MESSAGE });
        }
      });

    return () => controller.abort();
  }, [auditRevision]);

  async function changeRequirement(next: boolean) {
    setIsSaving(true);
    setError(null);

    try {
      const response = await fetch("/api/admin/security", {
        body: JSON.stringify({ requireTwoFactor: next }),
        headers: { "content-type": "application/json" },
        method: "PUT",
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        requireTwoFactor?: boolean;
      } | null;

      if (!response.ok || typeof payload?.requireTwoFactor !== "boolean") {
        setError(payload?.error ?? GENERIC_ERROR_MESSAGE);
        return;
      }

      setRequireTwoFactor(payload.requireTwoFactor);
      setAuditRevision((value) => value + 1);
    } catch {
      setError(GENERIC_ERROR_MESSAGE);
    } finally {
      setIsSaving(false);
    }
  }

  async function saveLimits() {
    setIsSaving(true);
    setError(null);
    setLimitsMessage(null);

    try {
      const response = await fetch("/api/admin/security", {
        body: JSON.stringify(limits),
        headers: { "content-type": "application/json" },
        method: "PUT",
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        sessionIdleMinutes?: number | null;
        sessionMaxHours?: number | null;
      } | null;

      if (!response.ok || payload?.sessionIdleMinutes === undefined) {
        setError(payload?.error ?? GENERIC_ERROR_MESSAGE);
        return;
      }

      const saved = {
        sessionIdleMinutes: payload.sessionIdleMinutes,
        sessionMaxHours: payload.sessionMaxHours ?? null,
      };

      setSavedLimits(saved);
      setLimits(saved);
      setLimitsMessage("Limiti di sessione salvati.");
      setAuditRevision((value) => value + 1);
    } catch {
      setError(GENERIC_ERROR_MESSAGE);
    } finally {
      setIsSaving(false);
    }
  }

  const limitsChanged =
    limits.sessionIdleMinutes !== savedLimits.sessionIdleMinutes ||
    limits.sessionMaxHours !== savedLimits.sessionMaxHours;

  return (
    <div className="space-y-5 border-t border-(--border) pt-8" id="security">
      <div className="space-y-2">
        <h3 className="text-lg font-extrabold tracking-[-0.02em] text-(--fg)">
          Sicurezza dell&apos;accesso
        </h3>
        <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
          La verifica in due passaggi chiede, dopo la password, un codice da
          un&apos;app di autenticazione (come 1Password, Google Authenticator o
          Microsoft Authenticator). Se la rendi obbligatoria, chi ha una
          password e non l&apos;ha ancora configurata dovrà farlo alla prossima
          apertura dell&apos;app e non potrà fare altro finché non l&apos;avrà
          fatto. Gli account che usano solo il single sign-on sono gestiti dal
          loro provider di identità. In ogni caso, dieci password errate per lo
          stesso indirizzo email bloccano l&apos;accesso per 15 minuti.
        </p>
      </div>

      {error ? (
        <div className="notice notice-danger" role="alert">
          {error}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <span
          className={`pill ${requireTwoFactor ? "pill-success" : "pill-neutral"}`}
        >
          {requireTwoFactor ? "Obbligatoria per tutti" : "Facoltativa"}
        </span>
        <button
          className={
            requireTwoFactor ? "btn-quiet btn-quiet-danger" : "btn-quiet"
          }
          disabled={isSaving}
          onClick={() => void changeRequirement(!requireTwoFactor)}
          type="button"
        >
          {isSaving
            ? "Salvataggio..."
            : requireTwoFactor
              ? "Non richiedere più la verifica in due passaggi"
              : "Richiedi la verifica in due passaggi"}
        </button>
      </div>

      <div className="space-y-3">
        <h4 className="text-[0.9375rem] font-bold text-(--fg)">Sessioni</h4>
        <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
          Per quanto tempo una persona resta connessa. Una modifica si applica a
          chiunque sia connesso in questo momento, dal suo clic successivo.
          Chiunque può anche uscire ovunque dalle proprie Impostazioni.
        </p>
        <div className="grid max-w-xl gap-4 sm:grid-cols-2">
          <label className="grid gap-1.5">
            <span className="text-[0.8125rem] font-semibold text-(--secondary)">
              Disconnetti dopo un&apos;inattività di
            </span>
            <select
              className="field-input"
              disabled={isSaving}
              onChange={(event) => {
                setLimitsMessage(null);
                setLimits((current) => ({
                  ...current,
                  sessionIdleMinutes:
                    event.target.value === ""
                      ? null
                      : Number(event.target.value),
                }));
              }}
              value={limits.sessionIdleMinutes ?? ""}
            >
              <option value="">Mai</option>
              {SESSION_IDLE_CHOICES.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {describeMinutes(minutes)}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5">
            <span className="text-[0.8125rem] font-semibold text-(--secondary)">
              Disconnetti al più tardi dopo
            </span>
            <select
              className="field-input"
              disabled={isSaving}
              onChange={(event) => {
                setLimitsMessage(null);
                setLimits((current) => ({
                  ...current,
                  sessionMaxHours:
                    event.target.value === ""
                      ? null
                      : Number(event.target.value),
                }));
              }}
              value={limits.sessionMaxHours ?? ""}
            >
              <option value="">7 giorni (predefinito)</option>
              {SESSION_MAX_HOURS_CHOICES.filter((hours) => hours !== 168).map(
                (hours) => (
                  <option key={hours} value={hours}>
                    {describeHours(hours)}
                  </option>
                ),
              )}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            className="btn-quiet"
            disabled={isSaving || !limitsChanged}
            onClick={() => void saveLimits()}
            type="button"
          >
            {isSaving ? "Salvataggio..." : "Salva limiti di sessione"}
          </button>
          {limitsMessage ? (
            <span className="text-sm text-(--secondary)" role="status">
              {limitsMessage}
            </span>
          ) : null}
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h4 className="text-[0.9375rem] font-bold text-(--fg)">
            Registro di controllo del sito
          </h4>
          <div className="flex flex-wrap gap-2">
            <button
              className="btn-quiet"
              onClick={() => setAuditRevision((value) => value + 1)}
              type="button"
            >
              Aggiorna
            </button>
            <a className="btn-quiet" href="/api/admin/audit?format=csv">
              Scarica in CSV
            </a>
          </div>
        </div>
        <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
          Accessi riusciti e non riusciti, modifiche alle modalità di accesso e
          modifiche a impostazioni, ruoli, logo, conferme di identità e blocchi
          della firma. Anche ogni busta ha un proprio registro, che il mittente
          può esportare dalla pagina della busta.
        </p>

        {audit?.error ? (
          <div className="notice notice-danger" role="alert">
            {audit.error}
          </div>
        ) : null}

        {audit?.chain ? (
          <p
            className={`notice ${audit.chain.ok ? "notice-success" : "notice-danger"}`}
            role="status"
          >
            {audit.chain.ok
              ? `Catena di hash integra su ${String(audit.chain.events)} eventi.`
              : `La catena di hash è interrotta all'evento ${String(audit.chain.brokenAtSequence)}: una riga è stata modificata o rimossa.`}
          </p>
        ) : null}

        {audit?.events ? (
          audit.events.length === 0 ? (
            <p className="text-sm text-(--secondary)">
              Nessun evento registrato.
            </p>
          ) : (
            <ul
              aria-label="Registro di controllo del sito"
              className="space-y-2"
            >
              {audit.events.map((event) => (
                <li className="well p-3 text-sm" key={event.id}>
                  <p className="font-semibold text-(--fg)">
                    {EVENT_LABELS[event.event] ?? event.event}
                    <span className="font-normal text-(--secondary)">
                      {" "}
                      {describeEvent(event)}
                    </span>
                  </p>
                  <p className="text-xs text-(--tertiary)">
                    {new Date(event.createdAt * 1000)
                      .toISOString()
                      .replace("T", " ")
                      .replace(/\.\d{3}Z$/, " UTC")}
                    {event.actorEmail ? ` · ${event.actorEmail}` : ""}
                    {event.ipAddress ? ` · ${event.ipAddress}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          )
        ) : null}
      </div>
    </div>
  );
}
