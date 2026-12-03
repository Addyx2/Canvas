import { z } from "zod";

import { authorizeEmbed, embedDenied, embedJson, isManager } from "@/lib/embed-auth";
import { prisma } from "@/lib/db";
import { GOAL_METRICS } from "@/lib/peak/passionboard-rules";

export const dynamic = "force-dynamic";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("").transform(() => undefined));
const schema = z
  .object({
    title: z.string().trim().min(2, "Name the goal").max(80),
    metric: z.enum(Object.keys(GOAL_METRICS) as [keyof typeof GOAL_METRICS]),
    startsOn: day,
    endsOn: day,
  })
  .refine((g) => !g.startsOn || !g.endsOn || g.startsOn <= g.endsOn, "The goal must end after it starts");

/** A manager sets a Passionboard goal: all time, or between two dates. */
export async function POST(request: Request) {
  const ctx = await authorizeEmbed(request, "peak");
  if (!ctx) return embedDenied();
  if (!isManager(ctx.claims)) return embedJson(ctx, { error: "Only managers can set goals." }, 403);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return embedJson(ctx, { error: parsed.error.issues[0]?.message ?? "Check the goal" }, 400);
  const g = parsed.data;
  const active = await prisma.peakGoal.count({ where: { installationId: ctx.installation.id, active: true } });
  if (active >= 10) return embedJson(ctx, { error: "End a goal before setting another: ten at a time." }, 409);
  const goal = await prisma.peakGoal.create({
    data: {
      installationId: ctx.installation.id,
      title: g.title,
      metric: g.metric,
      startsAt: g.startsOn ? new Date(`${g.startsOn}T00:00:00Z`) : null,
      endsAt: g.endsOn ? new Date(`${g.endsOn}T23:59:59Z`) : null,
      createdBy: ctx.claims.name,
    },
  });
  return embedJson(ctx, { ok: true, id: goal.id });
}
