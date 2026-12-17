import { SigningReportShell } from "@/components/signing-report/signing-report-shell";
import { getAuthSession } from "@/lib/auth/server";
import {
  getSigningReport,
  parseSigningReportPeriod,
  parseSigningReportScope,
  type SigningReport,
} from "@/lib/signing-report";

function firstValue(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

export default async function SigningReportPage({
  searchParams,
}: PageProps<"/signing-report">) {
  const session = await getAuthSession();
  const params = await searchParams;
  const period = parseSigningReportPeriod(firstValue(params.period));
  const scope = parseSigningReportScope(firstValue(params.view));
  let report: SigningReport | null = null;

  try {
    // Without a session the layout sends the visitor to sign in.
    report = session
      ? await getSigningReport(session.user.id, { period, scope })
      : null;
  } catch (error) {
    console.error("[signing-report] Could not load the report:", error);
    report = null;
  }

  return <SigningReportShell period={period} report={report} scope={scope} />;
}
