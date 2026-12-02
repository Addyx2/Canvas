// Peak Milestones: records each moment once and gives the installation's
// milestone Chorals for it. Called after every Peak event, and when a carer
// opens Peak (so anniversaries arrive on the day without an event).
import { prisma } from "@/lib/db";

import { addEntry } from "./ledger";
import { reached, type Milestone } from "./milestone-rules";
import { readPeakSettings } from "./settings";

export * from "./milestone-rules";

/** Records a milestone once; returns true if it's new. */
export async function award(installationId: string, memberId: string, m: Milestone, points: number): Promise<boolean> {
  const created = await prisma.peakMilestone.createMany({ data: [{ installationId, memberId, key: m.key, title: m.title, points }], skipDuplicates: true });
  if (created.count === 0) return false;
  if (points > 0) await addEntry({ installationId, memberId, kind: "MILESTONE", points, reason: `Milestone: ${m.title}`, sourceKey: `milestone:${memberId}:${m.key}` });
  return true;
}

/** Checks a member's facts and records any milestones they've newly reached. */
export async function checkMilestones(installationId: string, memberId: string, now = new Date()): Promise<Milestone[]> {
  const [installation, member, counts] = await Promise.all([
    prisma.installation.findUniqueOrThrow({ where: { id: installationId }, select: { settings: true } }),
    prisma.peakMember.findUniqueOrThrow({ where: { id: memberId }, select: { streak: true, startedAt: true } }),
    prisma.peakEntry.groupBy({ by: ["kind"], where: { memberId, kind: { in: ["SHIFT", "PRAISE", "RECOGNITION"] } }, _count: true }),
  ]);
  const count = (k: string) => counts.find((c) => c.kind === k)?._count ?? 0;
  const all = reached({ shifts: count("SHIFT"), streak: member.streak, praise: count("PRAISE"), recognitions: count("RECOGNITION"), startedAt: member.startedAt, now });
  const have = new Set((await prisma.peakMilestone.findMany({ where: { memberId }, select: { key: true } })).map((m) => m.key));
  const points = readPeakSettings(installation.settings).milestone;
  const fresh: Milestone[] = [];
  for (const m of all) if (!have.has(m.key) && (await award(installationId, memberId, m, points))) fresh.push(m);
  return fresh;
}
