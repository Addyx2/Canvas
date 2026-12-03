import { Prisma, type PeakEntryKind, type PeakMember } from "@prisma/client";

import { prisma } from "../db";
import { emitEvent } from "../webhooks";
import { DEFAULT_REWARDS, readPeakSettings } from "./settings";
import { choral } from "./words";

export class PeakError extends Error {}

/** Find or create the member for one of the platform's people, keeping their name and Aultrum ID current. */
export async function memberFor(installationId: string, personId: string, name?: string, aultrumId?: string | null): Promise<PeakMember> {
  const member = await findOrCreateMember(installationId, personId, name);
  return aultrumId ? linkAultrumId(member, aultrumId) : member;
}

/**
 * Chorals move with the carer (D48): members with the same Aultrum ID share one
 * balance across organisations. Only systems Aultrum trusts to send Aultrum IDs
 * (Platform.sharesAultrumId) can link one, so no system can claim someone else's.
 */
async function linkAultrumId(member: PeakMember, aultrumId: string): Promise<PeakMember> {
  if (member.aultrumId === aultrumId) return member;
  const trusted = await prisma.installation.findFirst({ where: { id: member.installationId, platform: { sharesAultrumId: true } }, select: { id: true } });
  if (!trusted) return member;
  return prisma.peakMember.update({ where: { id: member.id }, data: { aultrumId } });
}

/** The member and, through their Aultrum ID, the same carer in other organisations' Peak. */
export async function walletIds(memberId: string, db: Pick<typeof prisma, "peakMember"> = prisma): Promise<string[]> {
  const member = await db.peakMember.findUniqueOrThrow({ where: { id: memberId }, select: { id: true, aultrumId: true } });
  if (!member.aultrumId) return [member.id];
  const linked = await db.peakMember.findMany({ where: { aultrumId: member.aultrumId, installation: { platform: { sharesAultrumId: true } } }, select: { id: true } });
  return [...new Set([member.id, ...linked.map((m) => m.id)])];
}

async function findOrCreateMember(installationId: string, personId: string, name?: string): Promise<PeakMember> {
  const existing = await prisma.peakMember.findUnique({ where: { installationId_personId: { installationId, personId } } });
  if (existing) {
    if (name && name !== existing.name) return prisma.peakMember.update({ where: { id: existing.id }, data: { name } });
    return existing;
  }
  try {
    return await prisma.peakMember.create({ data: { installationId, personId, name: name || personId } });
  } catch (error) {
    // Two events for a new person at once: the other request created them.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return prisma.peakMember.findUniqueOrThrow({ where: { installationId_personId: { installationId, personId } } });
    }
    throw error;
  }
}

/** All their Chorals, wherever they earned them (D48). */
export async function balanceOf(memberId: string): Promise<number> {
  const sum = await prisma.peakEntry.aggregate({ where: { memberId: { in: await walletIds(memberId) } }, _sum: { points: true } });
  return sum._sum.points ?? 0;
}

/** Chorals earned and spent with this organisation only. */
export async function localBalance(memberId: string): Promise<number> {
  const sum = await prisma.peakEntry.aggregate({ where: { memberId }, _sum: { points: true } });
  return sum._sum.points ?? 0;
}

/** A cash-out is paid by this employer, so only from Chorals earned with them (D48). */
export const cashOutLimit = (total: number, local: number) => Math.max(0, Math.min(total, local));

export async function balances(installationId: string): Promise<Map<string, number>> {
  const rows = await prisma.peakEntry.groupBy({ by: ["memberId"], where: { installationId }, _sum: { points: true } });
  return new Map(rows.map((r) => [r.memberId, r._sum.points ?? 0]));
}

/**
 * Add a ledger entry. With a sourceKey, the same platform event never scores
 * twice: a repeat returns null instead of adding points again.
 */
export async function addEntry(entry: {
  installationId: string;
  memberId: string;
  kind: PeakEntryKind;
  points: number;
  reason: string;
  sourceKey?: string;
  byName?: string;
}) {
  try {
    return await prisma.peakEntry.create({ data: entry });
  } catch (error) {
    if (entry.sourceKey && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return null;
    throw error;
  }
}

export async function ensureRewards(installationId: string) {
  // Gems are set up separately, so they don't count: an organisation with only Gems still gets the defaults.
  const count = await prisma.peakReward.count({ where: { installationId, kind: { not: "GEM" } } });
  if (count === 0) await prisma.peakReward.createMany({ data: DEFAULT_REWARDS.map((r) => ({ ...r, installationId })) });
}

/**
 * A member asks for a reward. The points are held straight away (a REDEMPTION
 * entry) so they can't be spent twice; a declined request gives them back.
 */
export async function requestRedemption(installationId: string, memberId: string, rewardId: string) {
  const installation = await prisma.installation.findUniqueOrThrow({ where: { id: installationId } });
  const settings = readPeakSettings(installation.settings);
  return prisma.$transaction(
    async (tx) => {
      const reward = await tx.peakReward.findFirst({ where: { id: rewardId, installationId, active: true } });
      if (!reward) throw new PeakError("That reward isn't available.");
      if (reward.kind === "GEM" && reward.cost <= 0) throw new PeakError("This Gem is given by your organisation, not traded for Chorals.");
      const sum = await tx.peakEntry.aggregate({ where: { memberId: { in: await walletIds(memberId, tx) } }, _sum: { points: true } });
      const balance = sum._sum.points ?? 0;
      if (balance < reward.cost) throw new PeakError(`You need ${choral(reward.cost - balance)} more for this.`);
      if (reward.kind === "CASH_OUT") {
        const here = (await tx.peakEntry.aggregate({ where: { memberId }, _sum: { points: true } }))._sum.points ?? 0;
        const limit = cashOutLimit(balance, here);
        if (limit < reward.cost) throw new PeakError(`Cash-outs here use Chorals earned with ${installation.tenantName}: you can cash out up to ${choral(limit)}. Your other Chorals can go on perks and Gems.`);
      }
      const redemption = await tx.peakRedemption.create({
        data: {
          installationId,
          memberId,
          rewardId: reward.id,
          rewardName: reward.name,
          kind: reward.kind,
          points: reward.cost,
          amountPence: reward.kind === "CASH_OUT" ? reward.cost * settings.pointValuePence : null,
          valuePence: reward.kind === "GEM" ? reward.valuePence : null,
        },
      });
      await tx.peakEntry.create({
        data: {
          installationId,
          memberId,
          kind: "REDEMPTION",
          points: -reward.cost,
          reason: `Requested: ${reward.name}`,
          sourceKey: `redeem:${redemption.id}`,
        },
      });
      return redemption;
    },
    // Serialisable so two requests can't both pass the balance check.
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

/** A manager approves or declines a request. Approval tells the platform to pay or give it. */
export async function decideRedemption(installationId: string, redemptionId: string, approve: boolean, byName: string, note?: string) {
  const redemption = await prisma.peakRedemption.findFirst({
    where: { id: redemptionId, installationId },
    include: { member: true },
  });
  if (!redemption) throw new PeakError("That request no longer exists.");
  if (redemption.status !== "PENDING") throw new PeakError("That request has already been decided.");

  const updated = await prisma.peakRedemption.updateMany({
    where: { id: redemption.id, status: "PENDING" },
    data: { status: approve ? "APPROVED" : "DECLINED", decidedBy: byName, decidedAt: new Date(), note: note || null },
  });
  if (updated.count === 0) throw new PeakError("That request has already been decided.");

  if (!approve) {
    await addEntry({
      installationId,
      memberId: redemption.memberId,
      kind: "REVERSAL",
      points: redemption.points,
      reason: `Declined: ${redemption.rewardName}${note ? ` (${note})` : ""}`,
      sourceKey: `decline:${redemption.id}`,
      byName,
    });
    return;
  }
  await emitEvent(installationId, "peak.reward.redeemed", {
    redemptionId: redemption.id,
    personId: redemption.member.personId,
    name: redemption.member.name,
    reward: redemption.rewardName,
    kind: redemption.kind === "CASH_OUT" ? "cash_out" : redemption.kind === "GEM" ? "gem" : "perk",
    points: redemption.points,
    amountPence: redemption.amountPence,
    ...(redemption.kind === "GEM" ? { issued: false, valuePence: redemption.valuePence } : {}),
    approvedBy: byName,
  });
}
