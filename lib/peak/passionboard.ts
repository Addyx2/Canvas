// Passionboard: works out each goal's standings from what Peak already holds.
// A picked-up shift counts once it's completed, so picking up and dropping
// shifts can't climb the board.
import type { PeakEntryKind } from "@prisma/client";

import { prisma } from "@/lib/db";

import { rank, type GoalMetric, type Standing } from "./passionboard-rules";

export * from "./passionboard-rules";

const ENTRY_KIND: Record<Exclude<GoalMetric, "pickups">, PeakEntryKind> = { shifts: "SHIFT", on_time: "ON_TIME", praise: "PRAISE", recognition: "RECOGNITION" };

export async function standings(installationId: string, goal: { metric: string; startsAt: Date | null; endsAt: Date | null }): Promise<Standing[]> {
  const window = { ...(goal.startsAt ? { gte: goal.startsAt } : {}), ...(goal.endsAt ? { lte: goal.endsAt } : {}) };
  const counts = new Map<string, number>();
  if (goal.metric === "pickups") {
    const pickups = await prisma.peakPickup.findMany({ where: { installationId, ...(goal.startsAt || goal.endsAt ? { pickedAt: window } : {}) }, select: { memberId: true, shiftId: true } });
    const done = new Set(
      (await prisma.peakEntry.findMany({ where: { installationId, kind: "SHIFT", sourceKey: { in: pickups.map((p) => `shift:${p.shiftId}`) } }, select: { sourceKey: true } })).map((e) => e.sourceKey),
    );
    for (const p of pickups) if (done.has(`shift:${p.shiftId}`)) counts.set(p.memberId, (counts.get(p.memberId) ?? 0) + 1);
  } else if (goal.metric in ENTRY_KIND) {
    const rows = await prisma.peakEntry.groupBy({
      by: ["memberId"],
      where: { installationId, kind: ENTRY_KIND[goal.metric as keyof typeof ENTRY_KIND], ...(goal.startsAt || goal.endsAt ? { createdAt: window } : {}) },
      _count: true,
    });
    for (const r of rows) counts.set(r.memberId, r._count);
  }
  if (counts.size === 0) return [];
  const members = await prisma.peakMember.findMany({ where: { id: { in: [...counts.keys()] } }, select: { id: true, name: true } });
  return rank(members.map((m) => ({ memberId: m.id, name: m.name, count: counts.get(m.id) ?? 0 })));
}

/** Active goals with their top ten, and where the viewer stands if they're further down. */
export async function boards(installationId: string, viewerMemberId?: string) {
  const goals = await prisma.peakGoal.findMany({ where: { installationId, active: true }, orderBy: { createdAt: "desc" }, take: 10 });
  return Promise.all(
    goals.map(async (g) => {
      const all = await standings(installationId, g);
      const me = viewerMemberId ? (all.find((s) => s.memberId === viewerMemberId) ?? null) : null;
      return {
        id: g.id,
        title: g.title,
        metric: g.metric,
        startsAt: g.startsAt,
        endsAt: g.endsAt,
        top: all.slice(0, 10).map(({ memberId, ...s }) => ({ ...s, me: memberId === viewerMemberId })),
        me: me && me.place > 10 ? { place: me.place, count: me.count } : null,
        people: all.length,
      };
    }),
  );
}
