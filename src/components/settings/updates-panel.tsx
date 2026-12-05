"use client";

import { useState } from "react";

import { ShellButton } from "@/components/shared/form-shell";
import type { UpdateStatus } from "@/lib/software-update";

// The SignuDoc section of Settings, for the administrator: the version this
// install runs, a button that asks GitHub whether a newer one is out, and
// how to take it. Updating happens in the install's own GitHub repository,
// not here: a workflow there opens a pull request, and Vercel deploys it.

const linkClassName =
  "font-semibold text-(--accent-ink) underline decoration-[rgb(var(--accent-rgb)/0.35)] underline-offset-4";

export function UpdatesPanel({
  initialStatus,
}: {
  initialStatus: UpdateStatus;
}) {
  const [status, setStatus] = useState(initialStatus);
  const [isChecking, setIsChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const check = status.check;

  async function checkNow() {
    setIsChecking(true);
    setError(null);

    try {
      const response = await fetch("/api/admin/updates", { method: "POST" });
      const payload = (await response.json().catch(() => null)) as
        (UpdateStatus & { error?: undefined }) | { error: string } | null;

      if (!response.ok || !payload || "error" in payload) {
        setError(
          (payload && "error" in payload && payload.error) ||
            "Impossibile verificare gli aggiornamenti. Riprova.",
        );
        return;
      }

      setStatus(payload);
    } catch {
      setError("Impossibile verificare gli aggiornamenti. Riprova.");
    } finally {
      setIsChecking(false);
    }
  }

  return (
    <section
      className="panel scroll-mt-6 p-6 sm:p-8"
      data-animate="enter"
      data-animate-delay="2"
      id="signudoc"
    >
      <div className="space-y-6">
        <div className="space-y-2">
          <p className="section-eyebrow">Amministratore</p>
          <h2 className="text-2xl font-extrabold tracking-[-0.03em] text-(--fg)">
            SignuDoc
          </h2>
          <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
            Questo sito usa SignuDoc versione{" "}
            <span
              className="font-bold text-(--fg)"
              data-testid="running-version"
            >
              {status.current}
            </span>
            {status.commit ? (
              <>
                {" "}
                (commit <code className="text-(--fg)">{status.commit}</code>)
              </>
            ) : null}
            . Le nuove versioni vengono pubblicate su{" "}
            <a
              className={linkClassName}
              href={status.releasesUrl}
              rel="noreferrer"
              target="_blank"
            >
              GitHub
            </a>
            .
          </p>
        </div>

        <ShellButton
          className="w-fit"
          loading={isChecking}
          onClick={checkNow}
          variant="secondary"
        >
          {isChecking ? "Verifica in corso..." : "Verifica aggiornamenti"}
        </ShellButton>

        {error ? (
          <p className="notice notice-danger" role="alert">
            {error}
          </p>
        ) : null}

        {check && !error ? (
          check.ok ? (
            check.updateAvailable ? (
              <div className="space-y-4" role="status">
                <p className="notice notice-accent">
                  È disponibile <strong>{check.latest.name}</strong>. Questo
                  sito usa la versione {check.current}.
                </p>
                {check.latest.notes ? (
                  <div className="space-y-2">
                    <h3 className="text-base font-extrabold text-(--fg)">
                      Novità
                    </h3>
                    <div className="max-h-80 space-y-1 overflow-y-auto rounded-2xl bg-(--surface) px-5 py-4 text-sm leading-6 text-(--secondary)">
                      <ReleaseNotes notes={check.latest.notes} />
                    </div>
                  </div>
                ) : null}
                <a
                  className={linkClassName}
                  href={check.latest.url}
                  rel="noreferrer"
                  target="_blank"
                >
                  Leggi la versione su GitHub
                </a>
              </div>
            ) : (
              <p className="notice notice-success" role="status">
                Sei aggiornato. {check.latest.version} è la versione più
                recente.
              </p>
            )
          ) : (
            <p className="notice notice-warning" role="status">
              {check.error}{" "}
              <a
                className={linkClassName}
                href={status.releasesUrl}
                rel="noreferrer"
                target="_blank"
              >
                Vedi le versioni
              </a>
            </p>
          )
        ) : null}

        <HowToUpdate status={status} />
      </div>
    </section>
  );
}

/**
 * Release notes are Markdown. They are shown as plain text, with headings
 * and list items picked out and the rest of the markup dropped: nothing in
 * them becomes HTML or a link.
 */
function ReleaseNotes({ notes }: { notes: string }) {
  const clean = (text: string) =>
    text
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/[*_`]{1,3}([^*_`]+)[*_`]{1,3}/g, "$1");

  return notes.split(/\r?\n/).map((line, index) => {
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    const item = /^\s*[-*+]\s+(.*)$/.exec(line);

    if (heading) {
      return (
        <p className="pt-2 font-bold text-(--fg) first:pt-0" key={index}>
          {clean(heading[1])}
        </p>
      );
    }

    if (item) {
      return (
        <p className="flex gap-2 pl-1" key={index}>
          <span aria-hidden="true">•</span>
          <span>{clean(item[1])}</span>
        </p>
      );
    }

    return line.trim() ? <p key={index}>{clean(line)}</p> : null;
  });
}

function HowToUpdate({ status }: { status: UpdateStatus }) {
  const repository = status.repository;

  return (
    <div className="space-y-3 border-t border-(--border) pt-6">
      <h3 className="text-lg font-extrabold tracking-[-0.02em] text-(--fg)">
        Come aggiornare
      </h3>
      {repository && !repository.isUpstream ? (
        <>
          <ol className="max-w-2xl list-decimal space-y-2 pl-5 text-sm leading-6 text-(--secondary)">
            <li>
              Nel tuo repository{" "}
              <a
                className={linkClassName}
                href={repository.url}
                rel="noreferrer"
                target="_blank"
              >
                {repository.owner}/{repository.slug}
              </a>
              , apri il workflow Update SignuDoc e premi{" "}
              <strong className="text-(--fg)">Run workflow</strong>. Viene
              eseguito anche automaticamente una volta alla settimana.
            </li>
            <li>
              Apre una pull request con la nuova versione e Vercel ne crea
              un&apos;anteprima. Le tue modifiche al codice vengono mantenute;
              se sono in conflitto con l&apos;aggiornamento, il workflow indica
              quali file.
            </li>
            <li>
              Esegui il merge della pull request. Vercel la distribuisce e la
              build applica le modifiche al database richieste dalla nuova
              versione.
            </li>
          </ol>
          <a
            className="btn-quiet min-h-12 w-fit px-5 text-sm"
            href={repository.actionsUrl}
            rel="noreferrer"
            target="_blank"
          >
            Apri il workflow di aggiornamento
          </a>
          <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
            Il workflow non c&apos;è? Le copie create prima della versione 0.2.0
            non lo includono.{" "}
            <a
              className={linkClassName}
              href={repository.addWorkflowUrl}
              rel="noreferrer"
              target="_blank"
            >
              Crea il file
            </a>{" "}
            una volta nel tuo repository e incollaci{" "}
            <a
              className={linkClassName}
              href={status.workflowSourceUrl}
              rel="noreferrer"
              target="_blank"
            >
              il suo contenuto
            </a>
            . La{" "}
            <a
              className={linkClassName}
              href={status.docsUrl}
              rel="noreferrer"
              target="_blank"
            >
              guida all&apos;aggiornamento
            </a>{" "}
            contiene i dettagli.
          </p>
        </>
      ) : (
        <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
          Porta la nuova versione nel repository da cui è generato questo sito,
          poi distribuiscila. La{" "}
          <a
            className={linkClassName}
            href={status.docsUrl}
            rel="noreferrer"
            target="_blank"
          >
            guida all&apos;aggiornamento
          </a>{" "}
          spiega come fare, incluso un workflow GitHub che lo fa per te.
        </p>
      )}
    </div>
  );
}
