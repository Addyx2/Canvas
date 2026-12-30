import { CALL_STEPS, callStep, load, type CallStep } from "@/lib/gateway/calls";
import { verifiedTwilio } from "@/lib/gateway/channel";
import { later } from "@/lib/gateway/later";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Twilio asks what the caller hears next, and says when each part of a call is over. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string; step: string }> }) {
  const { id, step } = await params;
  const verified = await verifiedTwilio(request, id);
  if (!verified) return new Response("Forbidden", { status: 403 });
  const callId = new URL(request.url).searchParams.get("c") ?? "";
  const mine = await prisma.gatewayCall.count({ where: { id: callId, conversation: { installationId: id } } });
  if (!mine || !CALL_STEPS.includes(step as CallStep)) return new Response("Not found", { status: 404 });
  return callStep(await load(callId), step as CallStep, verified.params, later);
}
