import { authorizeEmbed, embedDenied, embedJson, isManager } from "@/lib/embed-auth";
import { memberFor } from "@/lib/peak/ledger";
import { recognise, RecognitionError, recognitionSchema } from "@/lib/peak/recognition";
import { readPeakSettings } from "@/lib/peak/settings";

export const dynamic = "force-dynamic";

/** Anyone in the organisation recognises a co-worker (Peak step 3). No limit. */
export async function POST(request: Request) {
  const ctx = await authorizeEmbed(request, "peak");
  if (!ctx) return embedDenied();
  const parsed = recognitionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return embedJson(ctx, { error: parsed.error.issues[0]?.message ?? "Check the details" }, 400);
  // A carer recognises as themselves; a manager as who the platform says they are.
  const from = isManager(ctx.claims) ? null : await memberFor(ctx.installation.id, ctx.claims.person!, ctx.claims.name);
  try {
    const done = await recognise({
      installationId: ctx.installation.id,
      ...parsed.data,
      fromName: from?.name ?? ctx.claims.name,
      fromMemberId: from?.id ?? null,
      chorals: readPeakSettings(ctx.installation.settings).recognition,
    });
    return embedJson(ctx, { ok: true, ...done });
  } catch (error) {
    if (error instanceof RecognitionError) return embedJson(ctx, { error: error.message }, 400);
    throw error;
  }
}
