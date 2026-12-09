import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import {
  DashboardDocumentsHeader,
  parseDashboardView,
  type DashboardView,
} from "@/components/dashboard/dashboard-documents-surface";
import { IncomingPanel } from "@/components/dashboard/incoming-panel";
import { isAdminUser } from "@/lib/auth/admin";
import { getAuthSession } from "@/lib/auth/server";
import { getDb } from "@/lib/db/connection";
import {
  listAllEnvelopesForAdmin,
  listEnvelopesForUser,
  listTeamEnvelopesForUser,
  type DashboardEnvelopePage,
} from "@/lib/envelopes";
import { dashboardViewsFor, incomingBadge } from "@/lib/dashboard-views";
import { listIncoming, type IncomingDocument } from "@/lib/incoming-signing";
import { listTeamsForUser } from "@/lib/teams";

/** Envelopes on one page of the dashboard. */
const DASHBOARD_PAGE_SIZE = 48;

type DashboardPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function firstValue(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

function buildDashboardHref({
  page,
  search,
  view,
}: {
  page: number;
  search: string;
  view: DashboardView;
}): string {
  const params = new URLSearchParams();

  if (view !== "mine") {
    params.set("view", view);
  }

  if (search) {
    params.set("q", search);
  }

  if (page > 1) {
    params.set("page", String(page));
  }

  const query = params.toString();

  return query ? `/dashboard?${query}` : "/dashboard";
}

export default async function DashboardPage({
  searchParams,
}: DashboardPageProps) {
  const session = await getAuthSession();
  const database = getDb();
  const params = await searchParams;
  const requestedView = parseDashboardView(firstValue(params.view));
  const search = firstValue(params.q).trim().slice(0, 160);
  const requestedPage = Number.parseInt(firstValue(params.page), 10);
  const page =
    Number.isSafeInteger(requestedPage) && requestedPage > 1
      ? requestedPage
      : 1;
  let result: DashboardEnvelopePage | undefined;
  let initialState: "default" | "empty" | "error" = "error";
  // Whose envelopes can be shown: one's own, one's teams' too when one is
  // on a team, and every sent one for an administrator.
  let views: DashboardView[] = ["mine"];
  let view: DashboardView = "mine";
  // Envelopes sent to this person, only for a verified email address.
  let incoming: IncomingDocument[] = [];
  // More were waiting than the list holds.
  let incomingTruncated = false;

  try {
    if (session) {
      const emailVerified = session.user.emailVerified === true;
      const [isAdmin, teams, incomingList] = await Promise.all([
        isAdminUser(session.user.id, database),
        listTeamsForUser(session.user.id, database),
        listIncoming(
          {
            email: session.user.email,
            emailVerified,
            userId: session.user.id,
          },
          database,
        ),
      ]);

      incoming = incomingList.documents;
      incomingTruncated = incomingList.truncated;
      views = dashboardViewsFor({
        emailVerified,
        hasIncoming: incoming.length > 0,
        isAdmin,
        onTeam: teams.length > 0,
        requestedView,
      });
      view = views.includes(requestedView) ? requestedView : "mine";
    }

    const filters = {
      limit: DASHBOARD_PAGE_SIZE,
      page,
      ...(search ? { search } : {}),
    };

    result =
      !session || view === "incoming"
        ? { envelopes: [], hasMore: false }
        : view === "all"
          ? await listAllEnvelopesForAdmin(session.user.id, filters, database)
          : view === "team"
            ? await listTeamEnvelopesForUser(session.user.id, filters, database)
            : await listEnvelopesForUser(session.user.id, filters, database);
    // Nothing at all yet, as opposed to nothing that matches or nothing
    // on this page.
    initialState =
      result.envelopes.length === 0 && !search && page === 1
        ? "empty"
        : "default";
  } catch {
    initialState = "error";
  }

  const badge = incomingBadge(incoming, incomingTruncated);

  if (session && view === "incoming" && initialState !== "error") {
    return (
      <div className="space-y-5">
        <DashboardDocumentsHeader
          incomingCount={badge.ready}
          incomingCountIsFloor={badge.more}
          view={view}
          views={views}
        />
        <IncomingPanel documents={incoming} truncated={incomingTruncated} />
      </div>
    );
  }

  return (
    <DashboardShell
      // A new search or view starts the shell afresh, with its own search box.
      key={`${view}:${search}`}
      envelopes={result?.envelopes}
      initialSearch={search}
      initialState={initialState}
      pagination={{
        newerHref:
          page > 1
            ? buildDashboardHref({ page: page - 1, search, view })
            : undefined,
        olderHref: result?.hasMore
          ? buildDashboardHref({ page: page + 1, search, view })
          : undefined,
      }}
      incomingCount={badge.ready}
      incomingCountIsFloor={badge.more}
      view={views.length > 1 ? view : undefined}
      views={views}
    />
  );
}
