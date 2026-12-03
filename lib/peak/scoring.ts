import type { Installation } from "@prisma/client";

import { prisma } from "../db";
import { addEntry, memberFor } from "./ledger";
import { award, checkMilestones, checkTitle } from "./milestones";
import { readPeakSettings } from "./settings";

// Turns platform events into points. Every event names the person with the
// platform's own ID; the event's shift or praise ID stops double scoring.

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 200) : undefined;
}

export interface ScoreResult {
  scored: { kind: string; points: number; title?: string }[];
  ignored?: string;
}

export async function scorePeakEvent(installation: Installation, type: string, data: Record<string, unknown>): Promise<ScoreResult> {
  const result = await score(installation, type, data);
  const personId = text(data.personId);
  if (!personId) return result;
  // Milestones follow from what was just scored (the 100th visit, 25 on time in a row).
  const member = await prisma.peakMember.findUnique({ where: { installationId_personId: { installationId: installation.id, personId } }, select: { id: true } });
  if (member) {
    const fresh = await checkMilestones(installation.id, member.id);
    for (const m of fresh) result.scored.push({ kind: "MILESTONE", points: readPeakSettings(installation.settings).milestone, title: m.title });
  }
  return result;
}

/** When they started with the organisation, if the event says, for work anniversaries. */
function startDate(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) || d.getTime() > Date.now() ? null : d;
}

async function score(installation: Installation, type: string, data: Record<string, unknown>): Promise<ScoreResult> {
  const settings = readPeakSettings(installation.settings);
  const personId = text(data.personId);
  if (!personId) return { scored: [], ignored: "No personId" };
  const name = text(data.name);
  const member = await memberFor(installation.id, personId, name, text(data.aultrumId));
  const startedAt = startDate(data.startedAt);
  if (startedAt && member.startedAt?.getTime() !== startedAt.getTime()) await prisma.peakMember.update({ where: { id: member.id }, data: { startedAt } });
  const scored: ScoreResult["scored"] = [];
  const add = async (kind: Parameters<typeof addEntry>[0]["kind"], points: number, reason: string, sourceKey?: string) => {
    if (points <= 0) return;
    const entry = await addEntry({ installationId: installation.id, memberId: member.id, kind, points, reason, sourceKey });
    if (entry) scored.push({ kind, points });
  };

  switch (type) {
    case "platform.person.updated":
      return { scored };

    case "platform.shift.completed": {
      const shiftId = text(data.shiftId);
      const label = text(data.shiftName) ?? "a shift";
      await add("SHIFT", settings.shift, `Completed ${label}`, shiftId ? `shift:${shiftId}` : undefined);
      return { scored };
    }

    case "platform.clock.in": {
      const shiftId = text(data.shiftId);
      const minutesLate = typeof data.minutesLate === "number" ? data.minutesLate : data.late === true ? settings.graceMinutes + 1 : 0;
      const onTime = minutesLate <= settings.graceMinutes;
      if (shiftId && (await prisma.peakEntry.findUnique({ where: { installationId_sourceKey: { installationId: installation.id, sourceKey: `clock:${shiftId}` } } }))) {
        return { scored, ignored: "Already scored" };
      }
      if (!onTime) {
        await prisma.peakMember.update({ where: { id: member.id }, data: { streak: 0 } });
        return { scored, ignored: "Late, so no Chorals and the streak resets" };
      }
      await add("ON_TIME", settings.onTime, "Clocked in on time", shiftId ? `clock:${shiftId}` : undefined);
      const { streak } = await prisma.peakMember.update({ where: { id: member.id }, data: { streak: { increment: 1 } } });
      if (settings.streakEvery > 0 && streak % settings.streakEvery === 0) {
        await add("STREAK", settings.streakBonus, `${streak} on-time clock-ins in a row`, shiftId ? `streak:${shiftId}` : undefined);
      }
      return { scored };
    }

    case "platform.shift.picked_up": {
      // Counted for Passionboard goals once the shift is completed; no Chorals by itself.
      const shiftId = text(data.shiftId);
      if (!shiftId) return { scored, ignored: "No shiftId" };
      await prisma.peakPickup.createMany({ data: [{ installationId: installation.id, memberId: member.id, shiftId }], skipDuplicates: true });
      return { scored };
    }

    case "platform.check.completed": {
      // A training course or check completed: a milestone in its own right.
      const checkId = text(data.checkId);
      if (!checkId) return { scored, ignored: "No checkId" };
      const title = checkTitle(text(data.kind) ?? "check", text(data.title));
      if (await award(installation.id, member.id, { key: `check:${checkId}`, title }, settings.milestone)) scored.push({ kind: "MILESTONE", points: settings.milestone, title });
      return { scored };
    }

    case "platform.praise.received": {
      const from = text(data.from) ?? "a client";
      const message = text(data.message);
      const praiseId = text(data.praiseId);
      await add("PRAISE", settings.praise, `Praise from ${from}${message ? `: “${message}”` : ""}`, praiseId ? `praise:${praiseId}` : undefined);
      return { scored };
    }
  }
  return { scored, ignored: `Peak doesn't score ${type}` };
}
