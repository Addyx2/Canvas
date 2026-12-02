// Peak Milestones' plain rules (Flowstate spec/peak.md): which moments in a
// carer's working life count. Kept apart from the database so screens and
// tests can use them. Work only: never who a visit was for, or why.

export const SHIFT_STEPS = [1, 10, 50, 100, 250, 500, 1000];
export const STREAK_STEPS = [10, 25, 50, 100];
export const PRAISE_STEPS = [1, 10, 25, 50];
export const RECOGNITION_STEPS = [1, 10, 25, 50];
export const YEAR_STEPS = [1, 2, 3, 5, 10, 15, 20];

export interface MilestoneFacts {
  shifts: number;
  /** Their current on-time streak; a streak milestone stays once reached. */
  streak: number;
  praise: number;
  recognitions: number;
  startedAt: Date | null;
  now: Date;
}

export interface Milestone {
  key: string;
  title: string;
}

const nth = (n: number) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n.toLocaleString("en-GB")}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
};

/** Whole years from a start date to now, by calendar date. */
export function yearsSince(start: Date, now: Date): number {
  let years = now.getUTCFullYear() - start.getUTCFullYear();
  if (now.getUTCMonth() < start.getUTCMonth() || (now.getUTCMonth() === start.getUTCMonth() && now.getUTCDate() < start.getUTCDate())) years--;
  return Math.max(0, years);
}

/** Every milestone these facts have reached. */
export function reached(f: MilestoneFacts): Milestone[] {
  const out: Milestone[] = [];
  for (const n of SHIFT_STEPS) if (f.shifts >= n) out.push({ key: `shifts:${n}`, title: n === 1 ? "First visit completed" : `${nth(n)} visit completed` });
  for (const n of STREAK_STEPS) if (f.streak >= n) out.push({ key: `streak:${n}`, title: `${n} on-time clock-ins in a row` });
  for (const n of PRAISE_STEPS) if (f.praise >= n) out.push({ key: `praise:${n}`, title: n === 1 ? "First praise" : `Praised ${n} times` });
  for (const n of RECOGNITION_STEPS) if (f.recognitions >= n) out.push({ key: `recognition:${n}`, title: n === 1 ? "First recognition from a co-worker" : `Recognised by co-workers ${n} times` });
  if (f.startedAt) {
    const years = yearsSince(f.startedAt, f.now);
    for (const n of YEAR_STEPS) if (years >= n) out.push({ key: `years:${n}`, title: `${n} year${n === 1 ? "" : "s"} with the team` });
  }
  return out;
}

/** The next visit milestone, for "12 visits to go". */
export function nextShiftStep(shifts: number): number | null {
  return SHIFT_STEPS.find((n) => n > shifts) ?? null;
}

/** A training course or check completed, from the platform. Training keeps its course name. */
export function checkTitle(kind: string, title: string | undefined): string {
  if (kind === "training") return `Completed ${title ? `${title} training` : "training"}`;
  return `${title ?? "A check"} done`;
}
