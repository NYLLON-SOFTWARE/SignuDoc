import { PlusIcon, SearchIcon } from "lucide-react";
import Link from "next/link";
import type { ChangeEventHandler, ReactNode } from "react";

import { cn } from "@/lib/cn";
import type { DashboardEnvelopeListItem } from "@/lib/envelopes";
import {
  DocumentThumbnail,
  SampleDocumentPage,
} from "@/components/shared/document-thumbnail";
import { ShellButton, StaticShellButton } from "@/components/shared/form-shell";
import { PageHeader } from "@/components/shared/page-header";

export type DashboardShellState = "default" | "empty" | "error";

/**
 * Whose envelopes the dashboard lists: one's own, one's teams' too, or, for
 * an administrator, everyone's.
 */
export type DashboardView = "all" | "mine" | "team";

const dashboardViews: readonly DashboardView[] = ["mine", "team", "all"];

const viewLabels: Record<DashboardView, string> = {
  all: "Di tutti",
  mine: "Le mie",
  team: "Del mio team",
};

/** The view named in the address, or one's own envelopes. */
export function parseDashboardView(value: string): DashboardView {
  return dashboardViews.find((view) => view === value) ?? "mine";
}

/** The dashboard's address for one view. */
export function dashboardViewHref(view: DashboardView): string {
  return view === "mine" ? "/dashboard" : `/dashboard?view=${view}`;
}

/** Links to the pages before and after this one, when there are any. */
export type DashboardPagination = {
  newerHref?: string;
  olderHref?: string;
};

export type DashboardFilter =
  "All" | "Draft" | "Sent" | "Completed" | "Declined" | "Voided";

type EnvelopeStatus = "draft" | "sent" | "completed" | "declined" | "voided";

export const filterOptions: readonly DashboardFilter[] = [
  "All",
  "Draft",
  "Sent",
  "Completed",
  "Declined",
  "Voided",
];

export const dashboardStatusFilterMap: Record<
  Exclude<DashboardFilter, "All">,
  EnvelopeStatus
> = {
  Completed: "completed",
  Declined: "declined",
  Draft: "draft",
  Sent: "sent",
  Voided: "voided",
};

/** What each filter is called on screen. */
const filterLabels: Record<DashboardFilter, string> = {
  All: "Tutte",
  Completed: "Completate",
  Declined: "Rifiutate",
  Draft: "Bozze",
  Sent: "Inviate",
  Voided: "Annullate",
};

const documentsDescription =
  "Segui bozze, buste inviate e accordi completati in un unico posto.";

const statusLabelMap: Record<EnvelopeStatus, string> = {
  completed: "Completata",
  declined: "Rifiutata",
  draft: "Bozza",
  sent: "Inviata",
  voided: "Annullata",
};

const statusPillClasses: Record<EnvelopeStatus, string> = {
  completed: "pill-success",
  declined: "pill-danger",
  draft: "pill-neutral",
  sent: "pill-accent",
  voided: "pill-neutral",
};

type DashboardDocumentsHeaderProps = {
  interactive?: boolean;
  /** Shown when there is more than one view to choose from. */
  view?: DashboardView;
  /** The views this person can choose from. */
  views?: readonly DashboardView[];
};

type DashboardDocumentsPanelProps = {
  envelopes: readonly DashboardEnvelopeListItem[];
  filteredEnvelopes: readonly DashboardEnvelopeListItem[];
  interactive?: boolean;
  isError?: boolean;
  onFilterChange?: (filter: DashboardFilter) => void;
  onReset?: () => void;
  onRetry?: () => void;
  onSearchChange?: ChangeEventHandler<HTMLInputElement>;
  pagination?: DashboardPagination;
  searchValue: string;
  selectedFilter: DashboardFilter;
  view?: DashboardView;
};

type EnvelopeGridProps = {
  envelopes: readonly DashboardEnvelopeListItem[];
  interactive: boolean;
};

type NoResultsStateProps = {
  interactive: boolean;
  onReset?: () => void;
};

type ErrorBannerProps = {
  interactive: boolean;
  onRetry?: () => void;
};

export function DashboardDocumentsHeader({
  interactive = true,
  view,
  views = [],
}: DashboardDocumentsHeaderProps) {
  const label = (
    <>
      <PlusIcon
        aria-hidden="true"
        className="size-[1.125rem]"
        strokeWidth={2.4}
      />
      Nuova busta
    </>
  );

  return (
    <>
      <PageHeader
        action={
          interactive ? (
            <ShellButton href="/envelopes/new">{label}</ShellButton>
          ) : (
            <StaticShellButton>{label}</StaticShellButton>
          )
        }
        description={
          view === "all"
            ? "Tutte le buste della tua organizzazione, chiunque le abbia inviate."
            : view === "team"
              ? "Le tue buste e quelle inviate dai membri del tuo team."
              : documentsDescription
        }
        title={
          view === "all"
            ? "Tutte le buste"
            : view === "team"
              ? "Buste del team"
              : "Documenti"
        }
      />
      {view && interactive && views.length > 1 ? (
        <nav aria-label="Di chi sono le buste" className="segmented self-start">
          {views.map((option) => (
            <Link
              aria-current={view === option ? "page" : undefined}
              className="segmented-item"
              data-active={view === option}
              href={dashboardViewHref(option)}
              key={option}
            >
              {viewLabels[option]}
            </Link>
          ))}
        </nav>
      ) : null}
    </>
  );
}

export function DashboardDocumentsPanel({
  envelopes,
  filteredEnvelopes,
  interactive = true,
  isError = false,
  onFilterChange,
  onReset,
  onRetry,
  onSearchChange,
  pagination,
  searchValue,
  selectedFilter,
  view,
}: DashboardDocumentsPanelProps) {
  const hasSeededEnvelopes = envelopes.length > 0;

  return (
    <section className="space-y-4" data-animate="enter" data-animate-delay="1">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div
          aria-label="Filtra i documenti"
          className="segmented self-start"
          role="group"
        >
          {filterOptions.map((filter) => {
            const isActive = filter === selectedFilter;

            if (!interactive) {
              return (
                <span
                  className="segmented-item"
                  data-active={isActive}
                  key={filter}
                >
                  {filterLabels[filter]}
                </span>
              );
            }

            return (
              <button
                aria-pressed={isActive}
                className="segmented-item"
                key={filter}
                onClick={() => onFilterChange?.(filter)}
                type="button"
              >
                {filterLabels[filter]}
              </button>
            );
          })}
        </div>

        {/* Typing narrows what is shown; Enter searches every envelope,
            not only this page. */}
        <SearchForm interactive={interactive}>
          {view && view !== "mine" ? (
            <input name="view" type="hidden" value={view} />
          ) : null}
          <label className="flex min-h-[2.625rem] w-full items-center gap-2.5 rounded-xl bg-white px-3.5 text-(--tertiary) transition focus-within:ring-3 focus-within:ring-ring/50">
            <SearchIcon aria-hidden="true" className="size-4 shrink-0" />
            <input
              aria-label="Cerca per titolo o email..."
              className="min-w-0 flex-1 bg-transparent py-2 text-sm text-(--fg) outline-none placeholder:text-(--placeholder)"
              name="q"
              onChange={interactive ? onSearchChange : undefined}
              placeholder="Cerca per titolo o email..."
              readOnly={!interactive}
              tabIndex={interactive ? undefined : -1}
              type="search"
              value={searchValue}
            />
          </label>
        </SearchForm>
      </div>

      {isError ? (
        <ErrorBanner interactive={interactive} onRetry={onRetry} />
      ) : null}

      {filteredEnvelopes.length > 0 ? (
        <EnvelopeGrid envelopes={filteredEnvelopes} interactive={interactive} />
      ) : hasSeededEnvelopes || searchValue || pagination?.newerHref ? (
        <NoResultsState interactive={interactive} onReset={onReset} />
      ) : null}

      {!isError && (hasSeededEnvelopes || pagination?.newerHref) ? (
        <div className="flex flex-wrap items-center justify-between gap-3 px-1">
          <p className="text-[0.8125rem] text-(--tertiary)">
            {filteredEnvelopes.length} di {envelopes.length}{" "}
            {envelopes.length === 1 ? "busta mostrata" : "buste mostrate"}
            {pagination?.newerHref || pagination?.olderHref
              ? " in questa pagina"
              : ""}
          </p>
          {interactive && (pagination?.newerHref || pagination?.olderHref) ? (
            <nav aria-label="Pagine" className="flex items-center gap-2">
              {pagination.newerHref ? (
                <ShellButton href={pagination.newerHref} variant="secondary">
                  Più recenti
                </ShellButton>
              ) : null}
              {pagination.olderHref ? (
                <ShellButton href={pagination.olderHref} variant="secondary">
                  Meno recenti
                </ShellButton>
              ) : null}
            </nav>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/** A real form on the dashboard; in the landing page's picture, a box. */
function SearchForm({
  children,
  interactive,
}: {
  children: ReactNode;
  interactive: boolean;
}) {
  const className = "w-full lg:w-[19rem]";

  if (!interactive) {
    return <div className={className}>{children}</div>;
  }

  return (
    <form action="/dashboard" className={className} method="get" role="search">
      {children}
    </form>
  );
}

function ErrorBanner({ interactive, onRetry }: ErrorBannerProps) {
  return (
    <div
      className="flex flex-col gap-4 rounded-2xl bg-(--danger-soft) px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
      role="alert"
    >
      <p className="text-sm font-semibold text-(--danger)">
        Non è stato possibile caricare i tuoi documenti. Riprova.
      </p>
      {interactive ? (
        <ShellButton onClick={onRetry} variant="secondary">
          Riprova
        </ShellButton>
      ) : (
        <StaticShellButton variant="secondary">Riprova</StaticShellButton>
      )}
    </div>
  );
}

function EnvelopeGrid({ envelopes, interactive }: EnvelopeGridProps) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-4">
      {envelopes.map((envelope) => (
        <li className="min-w-0" key={envelope.id}>
          <EnvelopeCard envelope={envelope} interactive={interactive} />
        </li>
      ))}
      <li className="min-w-0">
        <UploadCard interactive={interactive} />
      </li>
    </ul>
  );
}

function EnvelopeCard({
  envelope,
  interactive,
}: {
  envelope: DashboardEnvelopeListItem;
  interactive: boolean;
}) {
  const content = (
    <>
      <span className="flex h-52 items-center justify-center rounded-2xl bg-(--surface) p-3.5 transition group-hover:bg-[#f0f0f6]">
        {interactive ? (
          <DocumentThumbnail envelopeId={envelope.id} title={envelope.title} />
        ) : (
          <SampleDocumentPage seed={envelope.id} />
        )}
      </span>

      <span className="block min-w-0 space-y-1 px-1">
        <span
          className={cn(
            "block truncate text-[0.9375rem] font-bold leading-snug",
            envelope.status === "voided" ? "text-(--tertiary)" : "text-(--fg)",
          )}
          role="heading"
          aria-level={2}
        >
          {envelope.title}
        </span>
        {envelope.senderLabel ? (
          <span className="block truncate text-[0.8125rem] text-(--secondary)">
            <span className="sr-only">Inviata da </span>
            {envelope.senderLabel}
          </span>
        ) : null}
        <span className="block truncate text-[0.8125rem] text-(--tertiary)">
          {envelope.contextLine}
        </span>
      </span>

      <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-1 pb-0.5">
        <span
          aria-label={`Stato: ${
            envelope.expired ? "Scaduta" : statusLabelMap[envelope.status]
          }`}
          className={cn(
            "pill",
            envelope.expired
              ? "pill-danger"
              : statusPillClasses[envelope.status],
          )}
        >
          {envelope.statusLabel}
        </span>
        <span className="text-xs text-(--tertiary)">
          <span className="sr-only">Creata il </span>
          {envelope.createdAtLabel}
        </span>
      </span>
    </>
  );
  const className =
    "group panel flex h-full flex-col gap-3.5 rounded-[1.25rem] p-3.5";

  if (!interactive) {
    return <div className={className}>{content}</div>;
  }

  return (
    <Link
      className={cn(
        className,
        "transition hover:-translate-y-0.5 hover:shadow-(--shadow-lift)",
      )}
      href={`/envelopes/${envelope.id}`}
    >
      {content}
    </Link>
  );
}

/** The last tile in the grid: the way to add the next document. */
function UploadCard({ interactive }: { interactive: boolean }) {
  const content = (
    <>
      <span className="inline-flex size-11 items-center justify-center rounded-[0.875rem] bg-(--accent-soft) text-(--accent)">
        <PlusIcon aria-hidden="true" className="size-5" strokeWidth={2.4} />
      </span>
      Carica un PDF
    </>
  );
  const className =
    "flex h-full min-h-[17.5rem] flex-col items-center justify-center gap-2.5 rounded-[1.25rem] border-2 border-dashed border-(--border-strong) text-sm font-bold text-(--secondary)";

  if (!interactive) {
    return <div className={className}>{content}</div>;
  }

  return (
    <Link
      className={cn(
        className,
        "transition hover:border-(--accent) hover:bg-(--accent-softer) hover:text-(--accent-ink)",
      )}
      href="/envelopes/new"
    >
      {content}
    </Link>
  );
}

function NoResultsState({ interactive, onReset }: NoResultsStateProps) {
  return (
    <div className="panel px-6 py-12 text-center">
      <div className="mx-auto max-w-md space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          Nessun documento corrisponde alla ricerca
        </h2>
        <p className="text-sm leading-6 text-(--secondary)">
          Prova con un altro titolo, un&apos;altra email del firmatario o un
          altro filtro di stato.
        </p>
        <div className="flex justify-center pt-2">
          {interactive ? (
            <ShellButton onClick={onReset} variant="secondary">
              Reimposta i filtri
            </ShellButton>
          ) : (
            <StaticShellButton variant="secondary">
              Reimposta i filtri
            </StaticShellButton>
          )}
        </div>
      </div>
    </div>
  );
}
