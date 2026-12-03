import { authorizeEmbed, embedDenied, embedJson, isManager } from "@/lib/embed-auth";
import { prisma } from "@/lib/db";
import { balanceOf, cashOutLimit, ensureRewards, localBalance, memberFor, walletIds } from "@/lib/peak/ledger";
import { BADGES as BADGE_TYPES, badgeType } from "@/lib/peak/badges";
import { activeProvider } from "@/lib/peak/cashback-provider";
import { cashbackTotals } from "@/lib/peak/cashback-rules";
import { checkMilestones, nextShiftStep } from "@/lib/peak/milestones";
import { boards, GOAL_METRICS } from "@/lib/peak/passionboard";
import { RECOGNITION_BADGES } from "@/lib/peak/recognition";
import { readPeakSettings } from "@/lib/peak/settings";

export const dynamic = "force-dynamic";

const entrySelect = { id: true, kind: true, points: true, reason: true, byName: true, createdAt: true } as const;
const badgeSelect = { id: true, badge: true, note: true, byName: true, points: true, createdAt: true } as const;

function withName<T extends { badge: string }>(b: T) {
  return { ...b, name: badgeType(b.badge)?.name ?? "Recognition" };
}

/** Everything a Peak screen shows: the whole team for managers, one person for members. */
export async function GET(request: Request) {
  const ctx = await authorizeEmbed(request, "peak");
  if (!ctx) return embedDenied();
  const { installation, claims } = ctx;
  await ensureRewards(installation.id);
  const settings = readPeakSettings(installation.settings);
  const rewards = await prisma.peakReward.findMany({
    where: { installationId: installation.id, active: true },
    orderBy: { cost: "asc" },
    select: { id: true, name: true, description: true, kind: true, cost: true, category: true, sponsor: true, valuePence: true },
  });

  if (!isManager(claims)) {
    const member = await memberFor(installation.id, claims.person!, claims.name, claims.aid);
    const wallet = await walletIds(member.id);
    // Anniversaries arrive on the day, without waiting for an event.
    await checkMilestones(installation.id, member.id);
    const [balance, entries, redemptions, badges, offers, myClaims, team, stores, cashbacks, milestones, shifts] = await Promise.all([
      balanceOf(member.id),
      // Their Chorals from every organisation, each saying where (D48).
      prisma.peakEntry.findMany({ where: { memberId: { in: wallet } }, orderBy: { createdAt: "desc" }, take: 30, select: { ...entrySelect, installationId: true } }),
      prisma.peakRedemption.findMany({
        where: { memberId: member.id },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: { id: true, rewardName: true, kind: true, points: true, amountPence: true, valuePence: true, status: true, createdAt: true, decidedBy: true, note: true },
      }),
      prisma.peakBadge.findMany({ where: { memberId: member.id }, orderBy: { createdAt: "desc" }, take: 50, select: badgeSelect }),
      // Aultrum's partner offers are open to every carer on Peak.
      prisma.partnerOffer.findMany({
        where: { active: true, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
        orderBy: [{ category: "asc" }, { createdAt: "desc" }],
        select: { id: true, partner: true, title: true, description: true, category: true, headline: true, code: true, url: true, expiresAt: true },
      }),
      prisma.partnerOfferClaim.findMany({ where: { memberId: member.id }, select: { offerId: true } }),
      // Co-worker Recognition: anyone in the organisation, by name only (no balances).
      prisma.peakMember.findMany({ where: { installationId: installation.id, id: { not: member.id } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      // Cashbacks: Aultrum's partner stores, and this carer's own purchases (never shown to managers).
      prisma.cashbackPartner.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, description: true, rateBps: true, url: true } }),
      prisma.cashbackEarning.findMany({ where: { memberId: member.id }, orderBy: { purchasedAt: "desc" }, take: 50, select: { id: true, cashbackPence: true, spendPence: true, purchasedAt: true, status: true, partner: { select: { name: true } } } }),
      prisma.peakMilestone.findMany({ where: { memberId: member.id }, orderBy: { achievedAt: "desc" }, take: 30, select: { id: true, key: true, title: true, points: true, achievedAt: true } }),
      prisma.peakEntry.count({ where: { memberId: member.id, kind: "SHIFT" } }),
    ]);
    // Card linking: only that a card is linked and its last four digits; card details stay with the provider.
    const provider = await activeProvider();
    const card = provider
      ? await prisma.cashbackLink.findFirst({ where: { providerId: provider.id, memberId: member.id, linkedAt: { not: null }, removedAt: null }, orderBy: { linkedAt: "desc" }, select: { last4: true } })
      : null;
    // Cash-outs are paid by this employer, so only from Chorals earned here (D48).
    const here = await localBalance(member.id);
    const cashOut = cashOutLimit(balance, here);
    const otherPlaces = [...new Set(entries.map((e) => e.installationId).filter((id) => id !== installation.id))];
    const places = new Map((await prisma.installation.findMany({ where: { id: { in: otherPlaces } }, select: { id: true, tenantName: true } })).map((i) => [i.id, i.tenantName]));
    const claimed = new Set(myClaims.map((c) => c.offerId));
    return embedJson(ctx, {
      view: "member",
      tenantName: installation.tenantName,
      me: { name: member.name, balance, streak: member.streak, here, cashOut, elsewhere: balance - here, valuePence: cashOut * settings.pointValuePence },
      settings,
      rewards,
      entries: entries.map(({ installationId, ...e }) => ({ ...e, where: installationId === installation.id ? null : (places.get(installationId) ?? "another employer") })),
      redemptions,
      badges: badges.map(withName),
      // A code is only revealed once the carer opens the offer.
      offers: offers.map(({ code, url, ...o }) => ({ ...o, claimed: claimed.has(o.id), ...(claimed.has(o.id) ? { code, url } : {}) })),
      team,
      badgeTypes: RECOGNITION_BADGES,
      passionboard: await boards(installation.id, member.id),
      milestones: { list: milestones, shifts, nextShifts: nextShiftStep(shifts), startedAt: member.startedAt },
      cashback: { stores, purchases: cashbacks.slice(0, 10), totals: cashbackTotals(cashbacks), card: provider ? { provider: provider.name, linked: !!card, last4: card?.last4 ?? null } : null },
    });
  }

  const platform = await prisma.platform.findUnique({ where: { id: installation.platformId }, select: { builtIn: true, webhookUrl: true } });
  // Fairness (Peak's rules): managers see who's in the team, never a ranking or anyone's balance.
  const [members, pending, recent, approved, badges] = await Promise.all([
    prisma.peakMember.findMany({ where: { installationId: installation.id }, select: { id: true, personId: true, name: true }, orderBy: { name: "asc" } }),
    prisma.peakRedemption.findMany({
      where: { installationId: installation.id, status: "PENDING" },
      orderBy: { createdAt: "asc" },
      select: { id: true, rewardName: true, kind: true, points: true, amountPence: true, createdAt: true, member: { select: { name: true, personId: true } } },
    }),
    prisma.peakEntry.findMany({
      where: { installationId: installation.id },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { ...entrySelect, member: { select: { name: true } } },
    }),
    prisma.peakRedemption.findMany({
      where: { installationId: installation.id, status: "APPROVED" },
      orderBy: { decidedAt: "desc" },
      take: 10,
      select: { id: true, rewardName: true, kind: true, amountPence: true, decidedAt: true, decidedBy: true, member: { select: { name: true } } },
    }),
    prisma.peakBadge.findMany({ where: { installationId: installation.id }, orderBy: { createdAt: "desc" }, take: 10, select: { ...badgeSelect, member: { select: { name: true } } } }),
  ]);
  // Cash-outs go to a connected system's payroll; on its own, the organisation pays them.
  const paidBySystem = Boolean(platform && !platform.builtIn && platform.webhookUrl);
  return embedJson(ctx, {
    view: "manager",
    tenantName: installation.tenantName,
    settings,
    rewards,
    members,
    pending,
    recent,
    approved,
    paidBySystem,
    badges: badges.map(withName),
    badgeTypes: BADGE_TYPES,
    passionboard: await boards(installation.id),
    goalMetrics: Object.entries(GOAL_METRICS).map(([key, m]) => ({ key, label: m.label })),
  });
}
