// How soon an incoming document's deadline is, for the badge on the dashboard.
// Days are UTC calendar days, as the dates on the page are.

/** A deadline this many days away or fewer gets a badge. */
export const DUE_SOON_DAYS = 3;

const DAY = 24 * 60 * 60;

export type DueSoon = {
  /** "Due today", "Due tomorrow", "Due in 3 days". */
  label: string;
  /** Today or tomorrow: shown in the stronger colour. */
  urgent: boolean;
};

/** The badge for a deadline, or null when none is near (or none is set). */
export function describeDueSoon(
  expiresAt: number | null,
  now: number,
): DueSoon | null {
  if (expiresAt === null || expiresAt <= now) {
    return null;
  }

  const days = Math.floor(expiresAt / DAY) - Math.floor(now / DAY);

  if (days <= 0) {
    return { label: "Due today", urgent: true };
  }

  if (days === 1) {
    return { label: "Due tomorrow", urgent: true };
  }

  return days <= DUE_SOON_DAYS
    ? { label: `Due in ${String(days)} days`, urgent: false }
    : null;
}
