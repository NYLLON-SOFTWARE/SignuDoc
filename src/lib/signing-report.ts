import {
  type DbExecutor,
  getDb,
  queryMany,
  queryOne,
} from "./db/connection.ts";
import { isEnvelopeExpired } from "./envelope-deadline.ts";
import {
  envelopeListScopeClause,
  type EnvelopeListScope,
} from "./envelopes.ts";

// The signing report: how many of the envelopes sent in a period were
// completed, and how long that took.
//
// The envelopes are the ones SENT in the period, whenever they ended. The
// completion rate is completed / (completed + declined + voided + expired).
// An envelope that is still out has no outcome yet, so it is shown on its
// own and is never part of the rate.

const SECONDS_PER_DAY = 24 * 60 * 60;

export type SigningReportPeriod = "30d" | "90d" | "12m" | "all";

/**
 * Each period counts back from now, not from a calendar day, so it covers
 * the same envelopes whatever time zone the reader or the server is in.
 */
const PERIOD_DAYS: Record<SigningReportPeriod, number | null> = {
  "30d": 30,
  "90d": 90,
  "12m": 365,
  all: null,
};

export const signingReportPeriods: readonly SigningReportPeriod[] = [
  "30d",
  "90d",
  "12m",
  "all",
];

const DEFAULT_PERIOD: SigningReportPeriod = "90d";

const reportScopes: readonly EnvelopeListScope[] = ["mine", "team", "all"];

export type SigningReportEnvelope = {
  completedAt: number | null;
  expiresAt: number | null;
  sentAt: number;
  status: string;
};

export type SigningReportSummary = {
  completed: number;
  /** From 0 to 1, or null when no envelope has ended yet. */
  completionRate: number | null;
  declined: number;
  /** Completed, declined, voided or expired. */
  ended: number;
  expired: number;
  /** In seconds. Null when there is no completed envelope to time. */
  medianSeconds: number | null;
  p80Seconds: number | null;
  sent: number;
  stillOut: number;
  /** How many completed envelopes the times are taken from. */
  timed: number;
  voided: number;
};

export type SigningReport = {
  period: SigningReportPeriod;
  scope: EnvelopeListScope;
  /** The scopes this person can choose from. */
  scopes: EnvelopeListScope[];
  /** When the period starts. Null for all time. */
  since: number | null;
  summary: SigningReportSummary;
};

/** The period named in the address, or the last 90 days. */
export function parseSigningReportPeriod(value: string): SigningReportPeriod {
  return (
    signingReportPeriods.find((period) => period === value) ?? DEFAULT_PERIOD
  );
}

/** The scope named in the address, or one's own envelopes. */
export function parseSigningReportScope(value: string): EnvelopeListScope {
  return reportScopes.find((scope) => scope === value) ?? "mine";
}

/** The report's address. What is already the default is left out. */
export function signingReportHref(
  scope: EnvelopeListScope,
  period: SigningReportPeriod,
): string {
  const params = new URLSearchParams();

  if (scope !== "mine") {
    params.set("view", scope);
  }

  if (period !== DEFAULT_PERIOD) {
    params.set("period", period);
  }

  const query = params.toString();

  return query ? `/signing-report?${query}` : "/signing-report";
}

/**
 * A percentile by linear interpolation between the two nearest values, the
 * method of Postgres' percentile_cont and of Excel's PERCENTILE.INC. At 0.5
 * it is the usual median. Null when there are no values.
 */
export function interpolatedPercentile(
  values: readonly number[],
  fraction: number,
): number | null {
  if (values.length === 0) {
    return null;
  }

  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * fraction;
  const below = sorted[Math.floor(position)]!;
  const above = sorted[Math.ceil(position)]!;

  return below + (above - below) * (position - Math.floor(position));
}

/** Counts envelopes that have been sent: the caller leaves drafts out. */
export function summarizeSigningReport(
  envelopes: readonly SigningReportEnvelope[],
  nowUnixTimestamp: number,
): SigningReportSummary {
  const counts = {
    completed: 0,
    declined: 0,
    expired: 0,
    stillOut: 0,
    voided: 0,
  };
  const secondsToComplete: number[] = [];

  for (const envelope of envelopes) {
    switch (envelope.status) {
      case "completed":
        counts.completed += 1;

        // Without a completion time, or with one before the envelope was
        // sent, it still counts as completed but cannot be timed.
        if (
          envelope.completedAt !== null &&
          envelope.completedAt >= envelope.sentAt
        ) {
          secondsToComplete.push(envelope.completedAt - envelope.sentAt);
        }
        break;
      case "declined":
        counts.declined += 1;
        break;
      case "voided":
        counts.voided += 1;
        break;
      case "sent":
        // An expired envelope is still "sent" underneath. One sent before
        // deadlines existed has none, so it stays out until it is ended.
        if (isEnvelopeExpired(envelope, nowUnixTimestamp)) {
          counts.expired += 1;
        } else {
          counts.stillOut += 1;
        }
        break;
    }
  }

  const ended =
    counts.completed + counts.declined + counts.voided + counts.expired;

  return {
    ...counts,
    completionRate: ended > 0 ? counts.completed / ended : null,
    ended,
    medianSeconds: interpolatedPercentile(secondsToComplete, 0.5),
    p80Seconds: interpolatedPercentile(secondsToComplete, 0.8),
    sent: envelopes.length,
    timed: secondsToComplete.length,
  };
}

/**
 * Whose envelopes this person can report on, as on the dashboard: their
 * own, their teams' too when they are on one, and every sent one for an
 * administrator.
 */
async function listReportScopes(
  viewerUserId: string,
  database: DbExecutor,
): Promise<EnvelopeListScope[]> {
  const viewer = await queryOne<{ isAdmin: boolean; onTeam: boolean }>(
    database,
    `
      SELECT
        role = 'admin' AS "isAdmin",
        EXISTS (SELECT 1 FROM team_members WHERE user_id = $1) AS "onTeam"
      FROM public."user"
      WHERE id = $1
    `,
    [viewerUserId],
  );

  return [
    "mine",
    ...(viewer?.onTeam ? (["team"] as const) : []),
    ...(viewer?.isAdmin ? (["all"] as const) : []),
  ];
}

/**
 * The report for one person. A scope they may not see falls back to their
 * own envelopes, so a caller does not have to check it first.
 */
export async function getSigningReport(
  viewerUserId: string,
  requested: { period: SigningReportPeriod; scope: EnvelopeListScope },
  {
    database = getDb(),
    nowUnixTimestamp = Math.floor(Date.now() / 1000),
  }: { database?: DbExecutor; nowUnixTimestamp?: number } = {},
): Promise<SigningReport> {
  const scopes = await listReportScopes(viewerUserId, database);
  const scope = scopes.includes(requested.scope) ? requested.scope : "mine";
  const days = PERIOD_DAYS[requested.period];
  const since =
    days === null ? null : nowUnixTimestamp - days * SECONDS_PER_DAY;
  // A draft has not been sent, so it is in nobody's report, not even its
  // own sender's.
  const envelopes = await queryMany<SigningReportEnvelope>(
    database,
    `
      SELECT
        status,
        sent_at AS "sentAt",
        completed_at AS "completedAt",
        expires_at AS "expiresAt"
      FROM envelopes
      WHERE ${envelopeListScopeClause(scope)}
        AND status <> 'draft'
        AND sent_at >= $2
        AND sent_at <= $3
    `,
    [viewerUserId, since ?? 0, nowUnixTimestamp],
  );

  return {
    period: requested.period,
    scope,
    scopes,
    since,
    summary: summarizeSigningReport(envelopes, nowUnixTimestamp),
  };
}

const oneDecimal = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

/** "66.7%" */
export function formatCompletionRate(rate: number): string {
  return `${oneDecimal.format(rate * 100)}%`;
}

/** "2.5 days". Under a day in hours, under an hour in minutes. */
export function formatTimeToComplete(seconds: number): string {
  const minutes = Math.round(seconds / 60);

  if (minutes < 1) {
    return "Under a minute";
  }

  if (minutes < 60) {
    return describeAmount(minutes, "minute");
  }

  const hours = roundToTenth(seconds / 3600);

  return hours < 24
    ? describeAmount(hours, "hour")
    : describeAmount(roundToTenth(seconds / SECONDS_PER_DAY), "day");
}

function roundToTenth(value: number): number {
  return Math.round(value * 10) / 10;
}

function describeAmount(amount: number, unit: string): string {
  return `${oneDecimal.format(amount)} ${unit}${amount === 1 ? "" : "s"}`;
}
