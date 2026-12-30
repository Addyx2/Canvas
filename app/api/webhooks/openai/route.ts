import { after } from "next/server";

import { liveReady, validWebhook } from "@/lib/gateway/live/openai";
import { incoming } from "@/lib/gateway/live/session";

export const dynamic = "force-dynamic";
// Stays with the call after answering, then hands it to another server (lib/gateway/live/session.ts).
export const maxDuration = 300;

/** OpenAI says a call has arrived for Gateway. */
export async function POST(request: Request) {
  const startedAt = Date.now();
  if (!liveReady()) return new Response("Not found", { status: 404 });
  const body = await request.text();
  if (!validWebhook(request.headers, body)) return new Response("Invalid signature", { status: 401 });
  let event: Parameters<typeof incoming>[0];
  try {
    event = JSON.parse(body);
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  await incoming(event, startedAt, (work) => after(work));
  return new Response(null, { status: 200 });
}
