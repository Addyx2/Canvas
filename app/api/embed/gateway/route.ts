import { prisma } from "@/lib/db";
import { authorizeEmbed, embedDenied, embedJson, isManager } from "@/lib/embed-auth";
import { finishLost } from "@/lib/gateway/calls";
import { readGatewaySettings, twilioCredentials } from "@/lib/gateway/settings";

export const dynamic = "force-dynamic";

const ORDER = { NEEDS_PERSON: 0, WITH_PERSON: 1, WITH_AI: 2, CLOSED: 3 } as const;

/** The staff inbox: conversations needing a person first, then live ones, then recent closed ones. */
export async function GET(request: Request) {
  const ctx = await authorizeEmbed(request, "gateway");
  if (!ctx) return embedDenied();
  if (!isManager(ctx.claims)) return embedJson(ctx, { error: "Gateway's inbox is for staff." }, 403);
  const { installation } = ctx;
  await finishLost(installation.id);
  const [open, closed] = await Promise.all([
    prisma.gatewayConversation.findMany({
      where: { installationId: installation.id, status: { not: "CLOSED" } },
      orderBy: { lastMessageAt: "desc" },
      take: 100,
      include: { messages: { orderBy: { createdAt: "desc" }, take: 1 }, call: { select: { status: true } } },
    }),
    prisma.gatewayConversation.findMany({
      where: {
        installationId: installation.id,
        status: "CLOSED",
        OR: [{ lastMessageAt: { gt: new Date(Date.now() - 7 * 86400_000) } }, { followUp: true, followUpDoneAt: null }],
      },
      orderBy: { lastMessageAt: "desc" },
      take: 30,
      include: { messages: { orderBy: { createdAt: "desc" }, take: 1 }, call: { select: { status: true } } },
    }),
  ]);
  const conversations = [...open, ...closed]
    .sort((a, b) => ORDER[a.status] - ORDER[b.status] || b.lastMessageAt.getTime() - a.lastMessageAt.getTime())
    .map((c) => ({
      id: c.id,
      channel: c.channel,
      contact: c.channel === "WEBCHAT" ? "Web chat visitor" : c.contact,
      onCall: !!c.call && c.call.status !== "ENDED",
      contactName: c.contactName,
      intent: c.intent,
      status: c.status,
      summary: c.summary,
      handoverReason: c.handoverReason,
      staffName: c.staffName,
      lastMessageAt: c.lastMessageAt,
      preview: c.messages[0]?.body.slice(0, 140) ?? "",
      followUp: c.followUp && !c.followUpDoneAt,
    }));
  const settings = readGatewaySettings(installation.settings);
  return embedJson(ctx, {
    tenantName: installation.tenantName,
    conversations,
    channels: { webchat: settings.webchat, phone: (await twilioCredentials(settings))?.phoneNumber ?? null },
  });
}
