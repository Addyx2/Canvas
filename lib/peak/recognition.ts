// Co-worker Recognition (Peak step 3; Flowstate spec/peak.md, D45): anybody in
// the organisation can recognise anybody else, with no limit. Each recognition
// is kept like a badge (who, which badge, the note, from whom) and earns the
// person recognised the installation's recognition Chorals.
import { z } from "zod";

import { prisma } from "@/lib/db";

import { BADGES, badgeType } from "./badges";
import { addEntry } from "./ledger";
import { checkMilestones } from "./milestones";

export const recognitionSchema = z.object({
  memberId: z.string().min(1),
  /** One of Peak's badges; "team_player" when none is chosen. */
  badge: z.string().min(1).default("team_player"),
  note: z.string().trim().min(2, "Say what they did well").max(280),
});

/** Badges a co-worker can give: not "Praised by a family", which only a family's praise earns. */
export const RECOGNITION_BADGES = BADGES.filter((b) => b.key !== "family_praise");

export class RecognitionError extends Error {}

/**
 * Records a recognition. `fromMemberId` is set when a carer gives it (so they
 * can't recognise themselves); a manager gives it as themselves.
 */
export async function recognise(input: { installationId: string; memberId: string; badge: string; note: string; fromName: string; fromMemberId?: string | null; chorals: number }) {
  const type = badgeType(input.badge);
  if (!type || (input.fromMemberId && !RECOGNITION_BADGES.includes(type))) throw new RecognitionError("Choose a badge.");
  if (input.fromMemberId && input.fromMemberId === input.memberId) throw new RecognitionError("You can't recognise yourself.");
  const member = await prisma.peakMember.findFirst({ where: { id: input.memberId, installationId: input.installationId } });
  if (!member) throw new RecognitionError("That person isn't in Peak yet.");
  await prisma.peakBadge.create({
    data: { installationId: input.installationId, memberId: member.id, badge: type.key, note: input.note, byName: input.fromName, points: input.chorals },
  });
  if (input.chorals > 0) {
    await addEntry({ installationId: input.installationId, memberId: member.id, kind: "RECOGNITION", points: input.chorals, reason: `${type.name} from ${input.fromName}: “${input.note}”`, byName: input.fromName });
  }
  await checkMilestones(input.installationId, member.id);
  return { name: member.name, badge: type.name, chorals: input.chorals };
}
