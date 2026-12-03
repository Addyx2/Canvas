import { authorizeEmbed, embedDenied, embedJson, isManager } from "@/lib/embed-auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

/** A manager takes a goal off the Passionboard. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await authorizeEmbed(request, "peak");
  if (!ctx) return embedDenied();
  if (!isManager(ctx.claims)) return embedJson(ctx, { error: "Only managers can end goals." }, 403);
  const { id } = await params;
  const done = await prisma.peakGoal.updateMany({ where: { id, installationId: ctx.installation.id, active: true }, data: { active: false } });
  if (done.count === 0) return embedJson(ctx, { error: "That goal has already ended." }, 404);
  return embedJson(ctx, { ok: true });
}
