import { z } from "zod";

import { authorizeEmbed, embedDenied, embedJson, isManager, type EmbedContext } from "@/lib/embed-auth";
import { cvFor, cvView, deleteCv, privateUrl, shareUrl, updateCv } from "@/lib/peak/cv";
import { CV_SECTIONS, isCvSection } from "@/lib/peak/cv-rules";
import { memberFor } from "@/lib/peak/ledger";

export const dynamic = "force-dynamic";

// The Peak CV belongs to the carer (D51): only they see or change it here. Managers can't.
async function carer(request: Request): Promise<{ ctx: EmbedContext; memberId: string } | Response> {
  const ctx = await authorizeEmbed(request, "peak");
  if (!ctx) return embedDenied();
  if (isManager(ctx.claims)) return embedJson(ctx, { error: "A Peak CV belongs to the carer." }, 403);
  const member = await memberFor(ctx.installation.id, ctx.claims.person!, ctx.claims.name, ctx.claims.aid);
  return { ctx, memberId: member.id };
}

async function state(memberId: string) {
  const cv = await cvFor(memberId);
  return {
    headline: cv.headline,
    hidden: cv.hidden,
    shared: cv.shared,
    shareUrl: cv.shared ? shareUrl(cv.shareToken) : null,
    sections: CV_SECTIONS,
    view: await cvView(memberId, cv),
  };
}

export async function GET(request: Request) {
  const who = await carer(request);
  if (who instanceof Response) return who;
  return embedJson(who.ctx, await state(who.memberId));
}

const action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), headline: z.string().trim().max(280), hidden: z.array(z.string()).max(CV_SECTIONS.length) }),
  z.object({ action: z.literal("share"), on: z.boolean() }),
  z.object({ action: z.literal("open") }),
  z.object({ action: z.literal("delete") }),
]);

export async function POST(request: Request) {
  const who = await carer(request);
  if (who instanceof Response) return who;
  const { ctx, memberId } = who;
  const parsed = action.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return embedJson(ctx, { error: parsed.error.issues[0]?.message ?? "Check the details" }, 400);
  const a = parsed.data;
  if (a.action === "save") await updateCv(memberId, { headline: a.headline, hidden: a.hidden.filter(isCvSection) });
  if (a.action === "share") await updateCv(memberId, { shared: a.on });
  if (a.action === "delete") await deleteCv(memberId);
  if (a.action === "open") return embedJson(ctx, { url: await privateUrl((await cvFor(memberId)).shareToken) });
  return embedJson(ctx, await state(memberId));
}
