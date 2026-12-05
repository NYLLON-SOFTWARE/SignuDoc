import {
  DashboardDocumentsHeader,
  DashboardDocumentsPanel,
  type DashboardFilter,
} from "@/components/dashboard/dashboard-documents-surface";
import { Brand } from "@/components/layout/brand";
import { primaryNavItems } from "@/components/layout/nav-items";
import { cn } from "@/lib/cn";
import type { DashboardEnvelopeListItem } from "@/lib/envelopes";

const previewUser = {
  initials: "AR",
} as const;

const previewFilter: DashboardFilter = "All";

const previewEnvelopes: readonly DashboardEnvelopeListItem[] = [
  {
    contextLine: "2 firmatari · 6 campi posizionati",
    createdAtLabel: "15 mar 2026",
    id: "preview-draft",
    searchableEmails: ["ops@northline.example", "legal@riverbank.example"],
    status: "draft",
    statusLabel: "Bozza",
    title: "Contratto quadro di servizi",
  },
  {
    contextLine: "Inviata a: counsel@oakline.example, finance@aster.example",
    createdAtLabel: "10 mar 2026",
    id: "preview-completed",
    searchableEmails: ["counsel@oakline.example", "finance@aster.example"],
    status: "completed",
    statusLabel: "Completata",
    title: "Contratto di collaborazione autonoma",
  },
  {
    contextLine: "In attesa di: team@harbor.example",
    createdAtLabel: "8 mar 2026",
    id: "preview-sent",
    searchableEmails: ["team@harbor.example"],
    status: "sent",
    statusLabel: "1 di 2 firmati",
    title: "NDA - Demo del prodotto",
  },
  {
    contextLine: "Annullata il 10 mar 2026",
    createdAtLabel: "8 mar 2026",
    id: "preview-voided",
    searchableEmails: ["legal@atlas.example"],
    status: "voided",
    statusLabel: "Annullata",
    title: "Condizioni fornitore - Atlas",
  },
  {
    contextLine: "Rifiutata da: arivera@samplemail.example",
    createdAtLabel: "27 feb 2026",
    id: "preview-declined",
    searchableEmails: ["arivera@samplemail.example"],
    status: "declined",
    statusLabel: "Rifiutata",
    title: "Lettera di assunzione - A. Rivera",
  },
] as const;

export function LandingDashboardPreview() {
  return (
    <div
      aria-hidden="true"
      className="overflow-hidden rounded-[1.75rem] bg-(--page) shadow-(--shadow-soft) ring-1 ring-[rgba(28,29,43,0.06)]"
    >
      <div className="max-h-[46rem] overflow-hidden px-4 pb-6 sm:px-7">
        <div className="flex items-center justify-between gap-4 py-4">
          <div className="flex min-w-0 items-center gap-7">
            <Brand href="/" />
            <div className="hidden items-center gap-1 md:flex">
              {primaryNavItems.map((item) => (
                <span
                  className={cn(
                    "inline-flex min-h-9 items-center rounded-[0.625rem] px-3.5 text-sm",
                    item.href === "/dashboard"
                      ? "bg-white font-bold text-(--fg) shadow-(--shadow-xs)"
                      : "font-semibold text-(--secondary)",
                  )}
                  key={item.href}
                >
                  {item.label}
                </span>
              ))}
            </div>
          </div>
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-[#ffd9c2] text-[0.8125rem] font-bold text-[#7a3412]">
            {previewUser.initials}
          </span>
        </div>

        <div className="space-y-5">
          <DashboardDocumentsHeader interactive={false} />
          <DashboardDocumentsPanel
            envelopes={previewEnvelopes}
            filteredEnvelopes={previewEnvelopes}
            interactive={false}
            searchValue=""
            selectedFilter={previewFilter}
          />
        </div>
      </div>
    </div>
  );
}
