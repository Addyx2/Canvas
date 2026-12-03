// The Peak CV (D51): the carer's choices are kept; the CV is worked out from
// their verified work each time it's shown, across every employer their
// Aultrum ID links (D48, D49).
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { prisma } from "@/lib/db";
import { authSecret } from "@/lib/secret";
import { appUrl } from "@/lib/utils";

import { badgeType } from "./badges";
import { buildCv, type CvFacts, type CvView } from "./cv-rules";
import { walletIds } from "./ledger";

const token = () => `cv_${randomBytes(18).toString("base64url")}`;

async function ownerOf(memberId: string) {
  const member = await prisma.peakMember.findUniqueOrThrow({ where: { id: memberId }, select: { id: true, aultrumId: true } });
  return member.aultrumId ? `aid:${member.aultrumId}` : `member:${member.id}`;
}

/** The carer's CV choices, made on first use. Not shared until they say so. */
export async function cvFor(memberId: string) {
  const owner = await ownerOf(memberId);
  const existing = await prisma.peakCv.findUnique({ where: { owner } });
  if (existing) return existing;
  // Made before their Aultrum ID was known: it becomes their one CV.
  if (owner.startsWith("aid:")) {
    const before = await prisma.peakCv.findUnique({ where: { owner: `member:${memberId}` } });
    if (before) return prisma.peakCv.update({ where: { id: before.id }, data: { owner } });
  }
  try {
    return await prisma.peakCv.create({ data: { owner, memberId, shareToken: token() } });
  } catch {
    return prisma.peakCv.findUniqueOrThrow({ where: { owner } });
  }
}

export async function updateCv(memberId: string, data: { headline?: string; hidden?: string[]; shared?: boolean }) {
  const cv = await cvFor(memberId);
  return prisma.peakCv.update({ where: { id: cv.id }, data: { ...data, memberId } });
}

/** Deleting forgets the carer's choices and kills every link they shared. Their work records stay with their employers. */
export async function deleteCv(memberId: string) {
  await prisma.peakCv.deleteMany({ where: { owner: await ownerOf(memberId) } });
}

/** The facts, from every employer this carer's Aultrum ID links. */
export async function cvFacts(memberId: string, now = new Date()): Promise<CvFacts> {
  const ids = await walletIds(memberId);
  const [members, shifts, onTime, praise, badges, milestones] = await Promise.all([
    prisma.peakMember.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, startedAt: true, createdAt: true, installation: { select: { tenantName: true } } } }),
    prisma.peakEntry.groupBy({ by: ["memberId"], where: { memberId: { in: ids }, kind: "SHIFT" }, _count: true }),
    prisma.peakEntry.count({ where: { memberId: { in: ids }, kind: "ON_TIME" } }),
    prisma.peakEntry.count({ where: { memberId: { in: ids }, kind: "PRAISE" } }),
    // Badge names only: co-workers' notes are never on the CV.
    prisma.peakBadge.groupBy({ by: ["badge"], where: { memberId: { in: ids } }, _count: true }),
    prisma.peakMilestone.findMany({ where: { memberId: { in: ids } }, orderBy: { achievedAt: "desc" }, select: { key: true, title: true, achievedAt: true } }),
  ]);
  const visitsAt = new Map(shifts.map((s) => [s.memberId, s._count]));
  const me = members.find((m) => m.id === memberId);
  const seen = new Set<string>();
  return {
    name: me?.name ?? "",
    places: members.map((m) => ({ name: m.installation.tenantName, since: m.startedAt ?? m.createdAt, visits: visitsAt.get(m.id) ?? 0 })),
    visits: shifts.reduce((n, s) => n + s._count, 0),
    onTime,
    praise,
    recognition: Object.fromEntries(badges.map((b) => [badgeType(b.badge)?.name ?? b.badge, b._count])),
    // The same course or check at two employers shows once.
    milestones: milestones.filter((m) => (seen.has(m.title) ? false : (seen.add(m.title), true))),
    now,
  };
}

export async function cvView(memberId: string, choices: { headline: string; hidden: string[] }): Promise<CvView> {
  return buildCv(await cvFacts(memberId), choices);
}

// A short-lived address so the carer can open and download their own CV without sharing it.
const PRIVATE_MINUTES = 10;
async function sign(shareToken: string, exp: number) {
  return createHmac("sha256", `peak-cv:${await authSecret()}`).update(`${shareToken}.${exp}`).digest("base64url");
}

export const shareUrl = (shareToken: string) => appUrl(`/cv/${shareToken}`);

export async function privateUrl(shareToken: string, now = Date.now()) {
  const exp = Math.floor(now / 1000) + PRIVATE_MINUTES * 60;
  return appUrl(`/cv/${shareToken}?exp=${exp}&sig=${await sign(shareToken, exp)}`);
}

/** Who may see the CV at this address: anyone if the carer shared it, or the carer with a fresh private address. */
export async function cvByToken(shareToken: string, exp?: string, sig?: string) {
  const cv = await prisma.peakCv.findUnique({ where: { shareToken } });
  if (!cv) return null;
  if (cv.shared) return cv;
  const e = Number(exp);
  if (!sig || !Number.isInteger(e) || e < Date.now() / 1000) return null;
  const want = Buffer.from(await sign(shareToken, e));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got) ? cv : null;
}
