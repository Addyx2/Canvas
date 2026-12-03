// Peak Cashbacks (Flowstate spec/peak.md, D45): money back at partner stores,
// at a flat rate, coming with everyday shopping with no claiming step. Each
// purchase arrives with the store's or provider's reference, so it's counted
// once. Cashback comes from the partner, not the employer: managers never see it.
import type { CashbackStatus } from "@prisma/client";

import { prisma } from "@/lib/db";

import { cashbackFor } from "./cashback-rules";

export * from "./cashback-rules";

export class CashbackError extends Error {}

/** Records a purchase and its cashback. A reference seen before isn't counted again. */
export async function recordPurchase(input: { partnerId: string; installationId: string; personId: string; spendPence: number; purchasedAt: Date; reference: string }) {
  const member = await prisma.peakMember.findFirst({ where: { installationId: input.installationId, personId: input.personId } });
  return recordForMember({ ...input, memberId: member?.id ?? null });
}

/** The same, for a member already known (e.g. from their card link). */
export async function recordForMember(input: { partnerId: string; memberId: string | null; spendPence: number; purchasedAt: Date; reference: string }) {
  const [partner, member] = await Promise.all([
    prisma.cashbackPartner.findUnique({ where: { id: input.partnerId } }),
    input.memberId ? prisma.peakMember.findUnique({ where: { id: input.memberId } }) : null,
  ]);
  if (!partner) throw new CashbackError("That partner store doesn't exist.");
  if (!member) throw new CashbackError("That person isn't in Peak.");
  if (input.spendPence <= 0) throw new CashbackError("Enter what they spent.");
  const existing = await prisma.cashbackEarning.findUnique({ where: { reference: input.reference } });
  if (existing) return { earning: existing, duplicate: true };
  const earning = await prisma.cashbackEarning.create({
    data: {
      partnerId: partner.id,
      installationId: member.installationId,
      memberId: member.id,
      reference: input.reference,
      spendPence: input.spendPence,
      cashbackPence: cashbackFor(input.spendPence, partner.rateBps),
      purchasedAt: input.purchasedAt,
    },
  });
  return { earning, duplicate: false };
}

const NEXT: Record<CashbackStatus, CashbackStatus[]> = {
  PENDING: ["CONFIRMED", "REVERSED"],
  CONFIRMED: ["PAID", "REVERSED"],
  PAID: [],
  REVERSED: [],
};

/** Moves a purchase on: pending → due → paid, or returned before it's paid. */
export async function setCashbackStatus(id: string, to: CashbackStatus) {
  const earning = await prisma.cashbackEarning.findUnique({ where: { id } });
  if (!earning) throw new CashbackError("That purchase no longer exists.");
  if (!NEXT[earning.status].includes(to)) throw new CashbackError(`A purchase that's ${earning.status.toLowerCase()} can't become ${to.toLowerCase()}.`);
  const done = await prisma.cashbackEarning.updateMany({ where: { id, status: earning.status }, data: { status: to } });
  if (done.count === 0) throw new CashbackError("Someone else changed it just now.");
}
