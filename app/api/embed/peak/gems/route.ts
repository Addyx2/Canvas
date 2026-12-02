import { z } from "zod";

import { authorizeEmbed, embedDenied, embedJson, isManager } from "@/lib/embed-auth";
import { issueGem } from "@/lib/peak/gems";
import { PeakError } from "@/lib/peak/ledger";

export const dynamic = "force-dynamic";

const schema = z.object({
  memberId: z.string().min(1),
  rewardId: z.string().min(1),
  note: z.string().trim().max(200).optional(),
});

/** A manager issues a Gem outright: no Chorals spent, approved at once. */
export async function POST(request: Request) {
  const ctx = await authorizeEmbed(request, "peak");
  if (!ctx) return embedDenied();
  if (!isManager(ctx.claims)) return embedJson(ctx, { error: "Only managers can issue Gems." }, 403);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return embedJson(ctx, { error: "Choose a Gem" }, 400);
  try {
    const done = await issueGem({ installationId: ctx.installation.id, ...parsed.data, byName: ctx.claims.name });
    return embedJson(ctx, { ok: true, ...done });
  } catch (error) {
    if (error instanceof PeakError) return embedJson(ctx, { error: error.message }, 409);
    throw error;
  }
}
