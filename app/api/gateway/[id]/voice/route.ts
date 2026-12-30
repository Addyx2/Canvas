import { finishLost, incomingCall } from "@/lib/gateway/calls";
import { verifiedTwilio } from "@/lib/gateway/channel";
import { later } from "@/lib/gateway/later";

export const dynamic = "force-dynamic";
// Waits, after answering, to notice someone who hangs up without leaving a message.
export const maxDuration = 120;

/** Twilio calls this when someone rings the installation's number. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const verified = await verifiedTwilio(request, id);
  if (!verified) return new Response("Forbidden", { status: 403 });
  const { installation, params: form, creds } = verified;
  later(() => finishLost(installation.id));
  return incomingCall(installation, creds, form, later);
}
