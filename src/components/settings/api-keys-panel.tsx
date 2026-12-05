"use client";

import { useEffect, useState } from "react";

import type { ApiKeySummary } from "@/lib/api-keys";

// API keys for the public API (/api/v1). Administrators only. A new key is
// shown once, right after it is made, and never again.

const GENERIC_ERROR_MESSAGE = "Si è verificato un errore. Riprova.";
const API_DOCS_URL =
  "https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/docs/api.md";

const dateFormatter = new Intl.DateTimeFormat("it-IT", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

function formatDate(seconds: number | null) {
  return seconds === null
    ? null
    : dateFormatter.format(new Date(seconds * 1000));
}

// The same checks the server makes when a key is used, so that a key the
// API turns away never shows as active. Only a key that could still be
// used, or one stopped only by its owner's closing account, can be revoked.
function keyState(key: ApiKeySummary, now: number) {
  if (key.revokedAt !== null) {
    return { label: "Revocata", revocable: false, tone: "pill-neutral" };
  }

  if (key.expiresAt !== null && key.expiresAt <= now) {
    return { label: "Scaduta", revocable: false, tone: "pill-warning" };
  }

  if (key.ownerClosing) {
    return { label: "Sospesa", revocable: true, tone: "pill-warning" };
  }

  return { label: "Attiva", revocable: true, tone: "pill-success" };
}

export function ApiKeysPanel() {
  const [keys, setKeys] = useState<ApiKeySummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Why the list did not load, kept apart from the errors of a change so
  // that making or revoking a key does not hide it, with a way to retry.
  const [listError, setListError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [scope, setScope] = useState<"read" | "write">("write");
  const [expiry, setExpiry] = useState("365");
  const [isCreating, setIsCreating] = useState(false);
  const [newKey, setNewKey] = useState<{ key: string; name: string } | null>(
    null,
  );
  const [copied, setCopied] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  // When the list was last read, for telling which keys have expired.
  const [now, setNow] = useState(0);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const response = await fetch("/api/admin/api-keys", {
          cache: "no-store",
        });
        const payload = (await response.json().catch(() => null)) as {
          error?: string;
          keys?: ApiKeySummary[];
        } | null;

        if (cancelled) {
          return;
        }

        if (!response.ok || !payload?.keys) {
          setListError(payload?.error ?? GENERIC_ERROR_MESSAGE);
          return;
        }

        setNow(Math.floor(Date.now() / 1000));
        setKeys(payload.keys);
        setListError(null);
      } catch {
        if (!cancelled) {
          setListError(GENERIC_ERROR_MESSAGE);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [revision]);

  async function createKey() {
    // A key on screen stays until Done, so its one-time secret is never lost
    // to a second key that then fails to be made.
    if (newKey) {
      return;
    }

    setIsCreating(true);
    setError(null);
    setCopied(false);

    try {
      const response = await fetch("/api/admin/api-keys", {
        body: JSON.stringify({
          expiresInDays: expiry === "never" ? null : Number(expiry),
          name,
          scope,
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        key?: string;
        summary?: ApiKeySummary;
      } | null;

      if (!response.ok || !payload?.key || !payload.summary) {
        setError(payload?.error ?? GENERIC_ERROR_MESSAGE);
        return;
      }

      const created = payload.summary;

      setNewKey({ key: payload.key, name: created.name });
      setName("");
      // Shown at once, in case reading the list again fails.
      setKeys((current) => (current ? [created, ...current] : current));
      setRevision((value) => value + 1);
    } catch {
      setError(GENERIC_ERROR_MESSAGE);
    } finally {
      setIsCreating(false);
    }
  }

  async function revokeKey(key: ApiKeySummary) {
    setPendingId(key.id);
    setError(null);

    try {
      const response = await fetch(
        `/api/admin/api-keys/${encodeURIComponent(key.id)}`,
        { method: "DELETE" },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        key?: ApiKeySummary;
      } | null;

      if (!response.ok) {
        setError(payload?.error ?? GENERIC_ERROR_MESSAGE);
        return;
      }

      const revoked = payload?.key;

      setRevokingId(null);

      // Shown as revoked at once, in case reading the list again fails.
      if (revoked) {
        setKeys((current) =>
          current
            ? current.map((listed) =>
                listed.id === revoked.id ? revoked : listed,
              )
            : current,
        );
      }

      setRevision((value) => value + 1);
    } catch {
      setError(GENERIC_ERROR_MESSAGE);
    } finally {
      setPendingId(null);
    }
  }

  async function copyKey() {
    if (!newKey) {
      return;
    }

    try {
      await navigator.clipboard.writeText(newKey.key);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const trimmedName = name.trim();

  return (
    <div className="space-y-5 border-t border-(--border) pt-8">
      <div className="space-y-2">
        <h3 className="text-lg font-extrabold tracking-[-0.02em] text-(--fg)">
          Chiavi API
        </h3>
        <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
          Consenti a un&apos;altra app di creare e inviare buste tramite le{" "}
          <a
            className="font-semibold text-(--accent) underline-offset-4 hover:underline"
            href={API_DOCS_URL}
            rel="noreferrer"
            target="_blank"
          >
            API di SignuDoc
          </a>
          . Una chiave agisce come l&apos;amministratore che l&apos;ha creata:
          ciò che invia compare nei suoi documenti. Le chiavi saltano la
          verifica in due passaggi, quindi conservale nelle impostazioni segrete
          dell&apos;app, mai in un browser, e revocane una appena sospetti che
          sia stata divulgata.
        </p>
      </div>

      <div className="grid max-w-xl gap-4 sm:grid-cols-3">
        <label className="grid gap-1.5 sm:col-span-3">
          <span className="text-[0.8125rem] font-semibold text-(--secondary)">
            Nome
          </span>
          <input
            autoComplete="off"
            className="field-input"
            disabled={isCreating}
            maxLength={80}
            name="api-key-name"
            onChange={(event) => setName(event.target.value)}
            placeholder="Ad esempio: app di fatturazione"
            value={name}
          />
        </label>
        <label className="grid gap-1.5">
          <span className="text-[0.8125rem] font-semibold text-(--secondary)">
            Accesso
          </span>
          <select
            className="field-input"
            disabled={isCreating}
            name="api-key-scope"
            onChange={(event) =>
              setScope(event.target.value === "read" ? "read" : "write")
            }
            value={scope}
          >
            <option value="write">Lettura e scrittura</option>
            <option value="read">Sola lettura</option>
          </select>
        </label>
        <label className="grid gap-1.5">
          <span className="text-[0.8125rem] font-semibold text-(--secondary)">
            Scadenza
          </span>
          <select
            className="field-input"
            disabled={isCreating}
            name="api-key-expiry"
            onChange={(event) => setExpiry(event.target.value)}
            value={expiry}
          >
            <option value="30">Tra 30 giorni</option>
            <option value="90">Tra 90 giorni</option>
            <option value="365">Tra un anno</option>
            <option value="never">Mai</option>
          </select>
        </label>
        <div className="flex items-end">
          <button
            className="btn-quiet min-h-12 w-full px-5 text-sm"
            disabled={isCreating || newKey !== null || trimmedName.length === 0}
            onClick={() => void createKey()}
            type="button"
          >
            {isCreating ? "Creazione..." : "Crea chiave"}
          </button>
        </div>
      </div>

      {newKey ? (
        <div
          className="well grid max-w-2xl gap-3 p-4"
          data-testid="new-api-key"
          role="status"
        >
          <p className="text-sm font-semibold text-(--fg)">
            Copia ora la chiave per {newKey.name}. Non verrà mostrata di nuovo.
          </p>
          <code className="block overflow-x-auto rounded-lg border border-(--border) bg-(--paper) px-3 py-2 font-mono text-sm break-all text-(--fg)">
            {newKey.key}
          </code>
          <div className="flex flex-wrap gap-2">
            <button
              className="btn-quiet"
              onClick={() => void copyKey()}
              type="button"
            >
              {copied ? "Copiata" : "Copia"}
            </button>
            <button
              className="btn-quiet"
              onClick={() => setNewKey(null)}
              type="button"
            >
              Fine
            </button>
          </div>
        </div>
      ) : null}

      {error ? (
        <p className="notice notice-danger max-w-2xl" role="alert">
          {error}
        </p>
      ) : null}

      {listError ? (
        <div
          className="notice notice-danger flex max-w-2xl flex-wrap items-center justify-between gap-2"
          role="alert"
        >
          <span>
            {keys === null
              ? `Impossibile caricare le chiavi. ${listError}`
              : `L'elenco potrebbe non essere aggiornato. ${listError}`}
          </span>
          <button
            className="btn-quiet"
            onClick={() => setRevision((value) => value + 1)}
            type="button"
          >
            Riprova
          </button>
        </div>
      ) : null}

      {keys === null ? null : keys.length === 0 ? (
        <p className="text-sm text-(--secondary)">Nessuna chiave ancora.</p>
      ) : (
        <ul aria-label="Chiavi API" className="grid max-w-2xl gap-3">
          {keys.map((key) => {
            const state = keyState(key, now);
            const lastUsed = formatDate(key.lastUsedAt);
            const expires = formatDate(key.expiresAt);

            return (
              <li className="well grid gap-2 p-4" key={key.id}>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[0.9375rem] font-bold text-(--fg)">
                    {key.name}
                  </p>
                  <span className={`pill ${state.tone}`}>{state.label}</span>
                  <span className="pill pill-neutral">
                    {key.scope === "write"
                      ? "Lettura e scrittura"
                      : "Sola lettura"}
                  </span>
                </div>
                <p className="font-mono text-sm text-(--secondary)">
                  {key.prefix}…
                </p>
                <p className="text-sm text-(--secondary)">
                  Creata da {key.ownerName} il {formatDate(key.createdAt)}.{" "}
                  {lastUsed
                    ? `Ultimo utilizzo: ${lastUsed}.`
                    : "Mai utilizzata."}
                  {key.revokedAt === null && expires
                    ? ` Scade il ${expires}.`
                    : ""}
                </p>
                {state.label === "Sospesa" ? (
                  <p className="text-sm text-(--secondary)">
                    {key.ownerName} sta chiudendo il proprio account, quindi le
                    app che usano questa chiave vengono respinte. Verrà
                    eliminata insieme all&apos;account.
                  </p>
                ) : null}
                {state.revocable ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {revokingId === key.id ? (
                      <>
                        <span className="text-sm text-(--secondary)">
                          {state.label === "Sospesa"
                            ? "Revocare questa chiave? Non potrà più essere usata."
                            : "Revocare questa chiave? Le app che la usano smetteranno subito di funzionare."}
                        </span>
                        <button
                          className="btn-quiet btn-quiet-danger"
                          disabled={pendingId !== null}
                          onClick={() => void revokeKey(key)}
                          type="button"
                        >
                          {pendingId === key.id
                            ? "Revoca in corso..."
                            : "Revoca"}
                        </button>
                        <button
                          className="btn-quiet"
                          disabled={pendingId !== null}
                          onClick={() => setRevokingId(null)}
                          type="button"
                        >
                          Annulla
                        </button>
                      </>
                    ) : (
                      <button
                        aria-label={`Revoca ${key.name}`}
                        className="btn-quiet btn-quiet-danger"
                        disabled={pendingId !== null}
                        onClick={() => setRevokingId(key.id)}
                        type="button"
                      >
                        Revoca
                      </button>
                    )}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
