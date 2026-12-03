// The Peak CV (D51): what a carer's verified work says about them.
// Kept free of the database so it can be tested on its own.
//
// Never care records: visits are counted as work done, never who or why, and
// co-workers' notes are never shown (only the badge given).

export const CV_SECTIONS = [
  { key: "places", label: "Where you've worked" },
  { key: "visits", label: "Visits and time keeping" },
  { key: "praise", label: "Praise and recognition" },
  { key: "training", label: "Checks and training" },
  { key: "milestones", label: "Milestones" },
] as const;
export type CvSection = (typeof CV_SECTIONS)[number]["key"];
export const isCvSection = (k: string): k is CvSection => CV_SECTIONS.some((s) => s.key === k);

export interface CvPlace {
  name: string;
  since: Date;
  visits: number;
}

export interface CvFacts {
  name: string;
  places: CvPlace[];
  visits: number;
  onTime: number;
  praise: number;
  /** Recognition badges received, by badge name. */
  recognition: Record<string, number>;
  /** Milestones reached, newest first. Keys like "check:…" are checks and training. */
  milestones: { key: string; title: string; achievedAt: Date }[];
  now: Date;
}

export interface CvView {
  name: string;
  headline: string;
  timeInCare: string | null;
  places: { name: string; since: string; visits: number }[] | null;
  visits: { completed: number; onTimePercent: number | null } | null;
  praise: { praise: number; recognition: { name: string; count: number }[] } | null;
  training: { title: string; on: string }[] | null;
  milestones: { title: string; on: string }[] | null;
  asOf: string;
}

const month = (d: Date) => d.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** "2 years 3 months", from the earliest start to now. Under a month reads "Less than a month". */
export function timeBetween(from: Date, to: Date): string {
  let months = (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth());
  if (to.getUTCDate() < from.getUTCDate()) months--;
  if (months < 1) return "Less than a month";
  const [y, m] = [Math.floor(months / 12), months % 12];
  return [y ? `${y} year${y === 1 ? "" : "s"}` : null, m ? `${m} month${m === 1 ? "" : "s"}` : null].filter(Boolean).join(" ");
}

/** On-time clock-ins as a share of visits; none until there are enough visits to mean something. */
export function onTimePercent(visits: number, onTime: number): number | null {
  if (visits < 5) return null;
  return Math.min(100, Math.round((onTime / visits) * 100));
}

export function buildCv(f: CvFacts, choices: { headline: string; hidden: string[] }): CvView {
  const show = (k: CvSection) => !choices.hidden.includes(k);
  const earliest = f.places.reduce<Date | null>((a, p) => (!a || p.since < a ? p.since : a), null);
  const isTraining = (key: string) => key.startsWith("check:");
  const recognition = Object.entries(f.recognition).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return {
    name: f.name,
    headline: choices.headline,
    timeInCare: earliest ? timeBetween(earliest, f.now) : null,
    places: show("places") ? [...f.places].sort((a, b) => b.since.getTime() - a.since.getTime()).map((p) => ({ name: p.name, since: month(p.since), visits: p.visits })) : null,
    visits: show("visits") ? { completed: f.visits, onTimePercent: onTimePercent(f.visits, f.onTime) } : null,
    praise: show("praise") ? { praise: f.praise, recognition } : null,
    training: show("training") ? f.milestones.filter((m) => isTraining(m.key)).map((m) => ({ title: m.title, on: day(m.achievedAt) })) : null,
    milestones: show("milestones") ? f.milestones.filter((m) => !isTraining(m.key)).map((m) => ({ title: m.title, on: day(m.achievedAt) })) : null,
    asOf: day(f.now),
  };
}
