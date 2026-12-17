import Link from "next/link";
import type { ReactNode } from "react";

import { LocalTime } from "@/components/shared/local-time";
import { PageHeader } from "@/components/shared/page-header";
import { StatusPanel } from "@/components/shared/status-panel";
import {
  formatCompletionRate,
  formatTimeToComplete,
  signingReportHref,
  signingReportPeriods,
  type SigningReport,
  type SigningReportPeriod,
  type SigningReportSummary,
} from "@/lib/signing-report";

type SigningReportScope = SigningReport["scope"];

const scopeLabels: Record<SigningReportScope, string> = {
  all: "Everyone's",
  mine: "Mine",
  team: "My team",
};

const scopeDescriptions: Record<SigningReportScope, string> = {
  all: "How many of the envelopes your organization sends get signed, and how long it takes.",
  mine: "How many of the envelopes you send get signed, and how long it takes.",
  team: "How many of the envelopes you and your teammates send get signed, and how long it takes.",
};

const periodLabels: Record<SigningReportPeriod, string> = {
  "30d": "30 days",
  "90d": "90 days",
  "12m": "12 months",
  all: "All time",
};

function countEnvelopes(count: number): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? "envelope" : "envelopes"}`;
}

type SigningReportShellProps = {
  period: SigningReportPeriod;
  /** Null when it could not be loaded. */
  report: SigningReport | null;
  scope: SigningReportScope;
};

export function SigningReportShell({
  period,
  report,
  scope: requestedScope,
}: SigningReportShellProps) {
  const scope = report?.scope ?? requestedScope;

  return (
    <div className="space-y-5">
      <PageHeader
        description={scopeDescriptions[scope]}
        title="Signing report"
      />

      {report ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            {report.scopes.length > 1 ? (
              <ChoiceLinks
                label="Whose envelopes"
                options={report.scopes.map((option) => ({
                  href: signingReportHref(option, period),
                  isCurrent: option === scope,
                  label: scopeLabels[option],
                }))}
              />
            ) : null}
            <ChoiceLinks
              label="Period sent in"
              options={signingReportPeriods.map((option) => ({
                href: signingReportHref(scope, option),
                isCurrent: option === period,
                label: periodLabels[option],
              }))}
            />
          </div>
          <ReportBody report={report} />
        </>
      ) : (
        <StatusPanel
          action={{
            href: signingReportHref(scope, period),
            label: "Try again",
          }}
          description="Your envelopes are not affected. Please try again."
          title="We couldn't load the report"
          tone="error"
        />
      )}
    </div>
  );
}

function ChoiceLinks({
  label,
  options,
}: {
  label: string;
  options: readonly { href: string; isCurrent: boolean; label: string }[];
}) {
  return (
    <nav aria-label={label} className="segmented self-start">
      {options.map((option) => (
        <Link
          aria-current={option.isCurrent ? "page" : undefined}
          className="segmented-item"
          data-active={option.isCurrent}
          href={option.href}
          key={option.href}
        >
          {option.label}
        </Link>
      ))}
    </nav>
  );
}

function ReportBody({ report }: { report: SigningReport }) {
  const { since, summary } = report;

  return (
    <div className="space-y-4" data-animate="enter" data-animate-delay="1">
      <p className="px-1 text-[0.9375rem] leading-6 text-(--secondary)">
        <span className="font-bold text-(--fg)">
          {countEnvelopes(summary.sent)}
        </span>{" "}
        sent
        {since === null ? (
          " in all"
        ) : (
          <>
            {" since "}
            <LocalTime format="dateTime" timestamp={since} />
          </>
        )}
        , whenever they ended.
      </p>

      {summary.sent === 0 ? (
        <section className="panel px-6 py-12 text-center">
          <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
            No envelopes sent in this period
          </h2>
          <p className="mt-2 text-sm leading-6 text-(--secondary)">
            Drafts are not counted until they are sent.
          </p>
        </section>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <CompletionPanel summary={summary} />
          <TimePanel summary={summary} />
        </div>
      )}

      <section className="panel space-y-3 px-6 py-6 sm:px-8">
        <h2 className="text-lg font-extrabold tracking-[-0.02em] text-(--fg)">
          What is counted
        </h2>
        <ul className="max-w-3xl list-disc space-y-1.5 pl-5 text-sm leading-6 text-(--secondary)">
          <li>
            The completion rate is completed envelopes out of all that have
            ended: completed, declined, voided or expired.
          </li>
          <li>
            An envelope past its deadline counts as expired. If its sender sets
            a new deadline, it counts as out for signature again.
          </li>
          <li>
            Deleted envelopes are not counted, including those deleted by your
            organization&apos;s retention setting, so an older period can be
            incomplete.
          </li>
        </ul>
      </section>
    </div>
  );
}

function CompletionPanel({ summary }: { summary: SigningReportSummary }) {
  return (
    <ReportPanel
      detail={
        summary.completionRate === null
          ? "None of these envelopes has ended yet."
          : `${summary.completed.toLocaleString("en-US")} of ${countEnvelopes(summary.ended)} that ended ${summary.completed === 1 ? "was" : "were"} completed.`
      }
      title="Completion rate"
      value={
        summary.completionRate === null
          ? null
          : formatCompletionRate(summary.completionRate)
      }
    >
      <dl className="text-sm">
        <CountRow count={summary.completed} label="Completed" />
        <CountRow count={summary.declined} label="Declined" />
        <CountRow count={summary.voided} label="Voided" />
        <CountRow count={summary.expired} label="Expired" />
        <CountRow
          count={summary.stillOut}
          label="Still out for signature"
          note="Not part of the rate"
        />
      </dl>
    </ReportPanel>
  );
}

function TimePanel({ summary }: { summary: SigningReportSummary }) {
  const untimed = summary.completed - summary.timed;

  return (
    <ReportPanel
      detail={
        summary.medianSeconds === null
          ? "No completed envelope to time yet."
          : `Median from sent to completed, based on ${countEnvelopes(summary.timed)}.`
      }
      title="Time to complete"
      value={
        summary.medianSeconds === null
          ? null
          : formatTimeToComplete(summary.medianSeconds)
      }
    >
      {summary.p80Seconds === null ? null : (
        <dl className="text-sm">
          <ReportRow
            label="80th percentile"
            note="About 4 in 5 took this long or less"
            value={formatTimeToComplete(summary.p80Seconds)}
          />
        </dl>
      )}
      {untimed > 0 ? (
        <p className="text-sm leading-6 text-(--secondary)">
          {countEnvelopes(untimed)} completed without a usable completion time,
          so not timed here.
        </p>
      ) : null}
      {summary.medianSeconds !== null && summary.stillOut > 0 ? (
        <p className="text-sm leading-6 text-(--secondary)">
          {countEnvelopes(summary.stillOut)} still out{" "}
          {summary.stillOut === 1 ? "is" : "are"} not timed yet, so these times
          can get longer as the slower ones finish.
        </p>
      ) : null}
    </ReportPanel>
  );
}

function ReportPanel({
  children,
  detail,
  title,
  value,
}: {
  children: ReactNode;
  detail: string;
  title: string;
  /** Null when there is nothing to work it out from. */
  value: string | null;
}) {
  return (
    <section className="panel space-y-5 px-6 py-6 sm:px-8 sm:py-7">
      <div className="space-y-1.5">
        <h2 className="text-sm font-bold text-(--secondary)">{title}</h2>
        <p className="text-[2rem] font-extrabold leading-[1.15] tracking-[-0.03em] text-(--fg)">
          {value ?? "No data"}
        </p>
        <p className="text-sm leading-6 text-(--secondary)">{detail}</p>
      </div>
      {children}
    </section>
  );
}

function CountRow({
  count,
  label,
  note,
}: {
  count: number;
  label: string;
  note?: string;
}) {
  return (
    <ReportRow
      label={label}
      note={note}
      value={count.toLocaleString("en-US")}
    />
  );
}

function ReportRow({
  label,
  note,
  value,
}: {
  label: string;
  note?: string;
  value: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-t py-2.5">
      <dt className="min-w-0 text-(--secondary)">
        {label}
        {note ? (
          <span className="block text-xs leading-5 text-(--tertiary)">
            {note}
          </span>
        ) : null}
      </dt>
      <dd className="shrink-0 font-bold tabular-nums text-(--fg)">{value}</dd>
    </div>
  );
}
