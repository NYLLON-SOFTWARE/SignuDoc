// Which views the dashboard offers one person, and the badge on the "Action
// required" tab. Kept apart from the page so it can be tested.

export type DashboardViewName = "all" | "incoming" | "mine" | "team";

/**
 * The views to choose from. "Action required" is offered when something is
 * waiting, and also when the address asks for it by name (a bookmark, or the
 * way back from the signing page) and the account's email is verified, so
 * an empty list says "Nothing needs your action" instead of silently
 * showing Mine. An unverified account never gets it.
 */
export function dashboardViewsFor(input: {
  emailVerified: boolean;
  hasIncoming: boolean;
  isAdmin: boolean;
  onTeam: boolean;
  requestedView: DashboardViewName;
}): DashboardViewName[] {
  const showIncoming =
    input.hasIncoming ||
    (input.requestedView === "incoming" && input.emailVerified);

  return [
    "mine",
    ...(showIncoming ? (["incoming"] as const) : []),
    ...(input.onTeam ? (["team"] as const) : []),
    ...(input.isAdmin ? (["all"] as const) : []),
  ];
}

/**
 * The count on the tab: the documents ready to act on. When the list was
 * cut short and every row shown is ready, more may be ready beyond it, so
 * the count is a floor ("100+"), not exact.
 */
export function incomingBadge(
  documents: readonly { state: "ready" | "waiting" }[],
  truncated: boolean,
): { more: boolean; ready: number } {
  const ready = documents.filter(
    (document) => document.state === "ready",
  ).length;

  return { more: truncated && ready === documents.length, ready };
}
