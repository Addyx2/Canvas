// Peak Gems (Flowstate spec/peak.md, D45): bigger treats such as sponsored
// holidays, car insurance paid off, and gas and energy bills. A Gem is either
// traded for Chorals (a carer asks, a manager approves, like any reward) or
// issued outright by a manager. Gems are set up per organisation in the console.
import { prisma } from "@/lib/db";
import { emitEvent } from "@/lib/webhooks";

import { PeakError } from "./ledger";

export * from "./gem-categories";


/**
 * A manager gives a carer a Gem outright: no Chorals are spent, and it's
 * approved straight away, so the platform hears about it like any approved reward.
 */
export async function issueGem(input: { installationId: string; memberId: string; rewardId: string; byName: string; note?: string | null }) {
  const [gem, member] = await Promise.all([
    prisma.peakReward.findFirst({ where: { id: input.rewardId, installationId: input.installationId, kind: "GEM", active: true } }),
    prisma.peakMember.findFirst({ where: { id: input.memberId, installationId: input.installationId } }),
  ]);
  if (!gem) throw new PeakError("That Gem isn't available.");
  if (!member) throw new PeakError("That person isn't in Peak yet.");
  const now = new Date();
  const redemption = await prisma.peakRedemption.create({
    data: {
      installationId: input.installationId,
      memberId: member.id,
      rewardId: gem.id,
      rewardName: gem.name,
      kind: "GEM",
      points: 0,
      valuePence: gem.valuePence,
      status: "APPROVED",
      decidedBy: input.byName,
      decidedAt: now,
      note: input.note || null,
    },
  });
  await emitEvent(input.installationId, "peak.reward.redeemed", {
    redemptionId: redemption.id,
    personId: member.personId,
    name: member.name,
    reward: gem.name,
    kind: "gem",
    issued: true,
    points: 0,
    amountPence: null,
    valuePence: gem.valuePence,
    approvedBy: input.byName,
  });
  return { name: member.name, gem: gem.name };
}
