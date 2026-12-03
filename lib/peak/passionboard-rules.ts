// Passionboard (Flowstate D47): a leaderboard set by a goal. It ranks
// progress towards the goal only, never Chorals. Plain rules, kept apart from
// the database so screens and tests can use them.

export const GOAL_METRICS = {
  pickups: { label: "Open shifts picked up", unit: ["shift picked up", "shifts picked up"] },
  shifts: { label: "Visits completed", unit: ["visit", "visits"] },
  on_time: { label: "On-time clock-ins", unit: ["on-time clock-in", "on-time clock-ins"] },
  praise: { label: "Praise received", unit: ["praise", "praise"] },
  recognition: { label: "Recognition from co-workers", unit: ["recognition", "recognitions"] },
} as const;
export type GoalMetric = keyof typeof GOAL_METRICS;
export const isGoalMetric = (v: unknown): v is GoalMetric => typeof v === "string" && Object.hasOwn(GOAL_METRICS, v);

export const countLabel = (metric: string, n: number) => {
  const u = isGoalMetric(metric) ? GOAL_METRICS[metric].unit : (["", ""] as const);
  return `${n.toLocaleString("en-GB")} ${n === 1 ? u[0] : u[1]}`.trim();
};

export interface Standing {
  memberId: string;
  name: string;
  count: number;
  /** Shared when tied: 1, 1, 3. */
  place: number;
}

/**
 * Ranks people by their count, highest first. Ties share a place and are
 * listed by name. Nobody with nothing yet is listed: the board celebrates
 * progress, it doesn't single anyone out.
 */
export function rank(rows: { memberId: string; name: string; count: number }[]): Standing[] {
  const sorted = rows.filter((r) => r.count > 0).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const out: Standing[] = [];
  sorted.forEach((r, i) => out.push({ ...r, place: i > 0 && sorted[i - 1]!.count === r.count ? out[i - 1]!.place : i + 1 }));
  return out;
}

/** 1st, 2nd, 3rd, 11th, 21st. */
export function ordinal(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${{ 1: "st", 2: "nd", 3: "rd" }[n % 10] ?? "th"}`;
}

/** "All time", "Ends 31 Dec", "1–31 Dec", "Ended 30 Nov". */
export function goalWindow(g: { startsAt: Date | string | null; endsAt: Date | string | null }, now = new Date()): string {
  const f = (d: Date | string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Europe/London" });
  if (!g.startsAt && !g.endsAt) return "All time";
  if (g.endsAt && new Date(g.endsAt) < now) return `Ended ${f(g.endsAt)}`;
  if (g.startsAt && new Date(g.startsAt) > now) return `Starts ${f(g.startsAt)}`;
  if (g.startsAt && g.endsAt) return `${f(g.startsAt)} – ${f(g.endsAt)}`;
  return g.endsAt ? `Ends ${f(g.endsAt)}` : `From ${f(g.startsAt!)}`;
}
