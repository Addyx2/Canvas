import { authorizeEmbed, embedDenied, embedJson, isManager } from "@/lib/embed-auth";
import { linkAddress } from "@/lib/peak/cashback-provider";
import { memberFor } from "@/lib/peak/ledger";
import { appUrl } from "@/lib/utils";

export const dynamic = "force-dynamic";

/** A carer asks to link a card: the provider's page, with their opaque reference (docs/CASHBACK_PROVIDER.md). */
export async function POST(request: Request) {
  const ctx = await authorizeEmbed(request, "peak");
  if (!ctx) return embedDenied();
  if (isManager(ctx.claims)) return embedJson(ctx, { error: "Carers link their own cards." }, 403);
  const member = await memberFor(ctx.installation.id, ctx.claims.person!, ctx.claims.name, ctx.claims.aid);
  const url = await linkAddress(member.id, appUrl("/cashback/linked"));
  if (!url) return embedJson(ctx, { error: "Card linking isn't open yet." }, 409);
  return embedJson(ctx, { url });
}
