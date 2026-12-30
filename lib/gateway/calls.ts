import type { GatewayCall, GatewayConversation, Installation } from "@prisma/client";

import { chargeAllowance } from "../allowance";
import { prisma } from "../db";
import { appUrl } from "../utils";
import { addMessage, closeConversation, handOver, passOn } from "./conversations";
import { findCaller, normalisePhone } from "./directory";
import { EMERGENCY_REPLY, looksLikeEmergency } from "./emergency";
import { finish } from "./live/finish";
import { liveReady, sipAddress } from "./live/openai";
import { chargeNumberThisMonth, orgOf } from "./number";
import { readGatewaySettings, serviceNameOf, type TwilioCredentials } from "./settings";
import { askForMessage, dialOffice, engaged, say, talkOn, voice } from "./voice";

// A phone call to Gateway's number, step by step. The office's phone rings
// unless an admin has let Gateway answer; if Gateway can't, the office rings;
// if nobody can, the caller leaves a message. However a call ends, it's a
// conversation in the inbox, and anything left to do is with the team.

export type Later = (work: () => Promise<unknown>) => void;
export type FullCall = GatewayCall & { conversation: GatewayConversation & { installation: Installation } };

/** How long Gateway stays on one call. The phone network ends it, whatever else happens. */
export const MAX_CALL_S = 15 * 60;
/** Every minute costs money and anyone can ring, so an organisation and a caller each have a day's limit of calls with Gateway. */
const PER_DAY = () => Number(process.env.GATEWAY_CALLS_PER_DAY) || 50;
const PER_CALLER = 10;
/** Lets whoever is listening keep the last words first. */
const SETTLE_MS = () => Number(process.env.LIVE_SETTLE_MS) || 4_000;
const MESSAGE_MS = () => Number(process.env.GATEWAY_MESSAGE_MS) || 90_000;
export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export const WITHHELD = "Number withheld";
/** What Twilio sends when a caller hides their number. */
const HIDDEN = new Set(["+266696687", "+7378742833", "+2562533", "+8656696", "+86282452253"]);
export const callerNumber = (from: string | undefined) => {
  const phone = normalisePhone(from);
  return phone && !HIDDEN.has(phone) ? phone : null;
};

export const load = (id: string): Promise<FullCall> =>
  prisma.gatewayCall.findUniqueOrThrow({ where: { id }, include: { conversation: { include: { installation: true } } } });
export const settingsOf = (call: FullCall) => readGatewaySettings(call.conversation.installation.settings);
export const serviceOf = (call: FullCall) => serviceNameOf(settingsOf(call), call.conversation.installation.tenantName);
/** The office's phone, unless it's the number they're already on. */
export const officePhone = (call: FullCall) => {
  const phone = normalisePhone(settingsOf(call).onCallPhone);
  return phone && phone !== call.line ? phone : null;
};
const stepUrl = (call: FullCall, step: CallStep) => appUrl(`/api/gateway/${call.conversation.installationId}/voice/${step}?c=${encodeURIComponent(call.id)}`);

/** Pays for the minutes a call has reached. False when there are no credits left for them. */
export async function payFor(call: FullCall, key: string, minutes = 1): Promise<boolean> {
  if (minutes < 1) return true;
  return (await chargeAllowance(await orgOf(call.conversation.installation), "call_minute", minutes, `call:${call.id}:${key}`)).ok;
}

/** Someone rings Gateway's number. */
export async function incomingCall(installation: Installation, creds: TwilioCredentials, form: Record<string, string>, later: Later): Promise<Response> {
  const phone = callerNumber(form.From);
  // The office's phone is diverted to this number.
  if (phone && phone === normalisePhone(creds.phoneNumber)) return engaged();
  const settings = readGatewaySettings(installation.settings);
  const service = serviceNameOf(settings, installation.tenantName);
  const person = await findCaller(installation.id, phone);
  if (creds.aultrum) await chargeNumberThisMonth(installation);
  const who = { installationId: installation.id, channel: "VOICE" as const, contact: phone ?? WITHHELD, contactName: person?.name ?? null, personId: person?.personId ?? null };

  // Calls are paid by the minute from the Allowance; with no credits, the call is noted for the team to return.
  const paid = await chargeAllowance(await orgOf(installation), "call_minute", 1, `call:${form.CallSid ?? crypto.randomUUID()}:0`);
  if (!paid.ok) {
    await prisma.gatewayConversation.create({ data: { ...who, status: "NEEDS_PERSON", handoverReason: "Missed call: Gateway is paused because the Allowance has run out of credits. Please call back." } });
    return voice(say(`Thank you for calling ${service}. We can't take your call right now. If anyone is in danger, hang up and call 999. A member of the team will call you back.`));
  }
  const conversation = await prisma.gatewayConversation.create({ data: { ...who, intent: "OTHER", call: { create: { line: creds.phoneNumber } } }, include: { call: true } });
  const call = await load(conversation.call!.id);
  const hello = `Thank you for calling ${service}.`;
  if (settings.calls === "gateway") return (await toGateway(call, hello)) ?? toOffice(call, hello, later);
  return toOffice(call, hello, later);
}

/** Rings the office, or goes on to what happens when it can't. */
async function toOffice(call: FullCall, lead: string, later: Later): Promise<Response> {
  const phone = officePhone(call);
  if (!phone) return officeMissed(call, lead, later);
  await prisma.gatewayCall.update({ where: { id: call.id }, data: { status: "OFFICE" } });
  return voice(say(`${lead} We're putting you through.`), dialOffice(phone, call.line, stepUrl(call, "office"), stepUrl(call, "office-ended")));
}

/** Nobody at the office answered. Gateway takes it if an admin has said so and hasn't tried already; otherwise they leave a message. */
async function officeMissed(call: FullCall, lead: string, later: Later): Promise<Response> {
  await prisma.gatewayCall.update({ where: { id: call.id }, data: { officeMissed: true } });
  if (settingsOf(call).calls === "missed" && !call.error) {
    const gateway = await toGateway(call, lead);
    if (gateway) return gateway;
  }
  return askMessage(call, lead, later);
}

/** Hanging up instead of speaking tells us nothing, so it counts as missed when no message has come in a while. */
async function askMessage(call: FullCall, lead: string, later: Later): Promise<Response> {
  await prisma.gatewayCall.update({ where: { id: call.id }, data: { status: "MESSAGE" } });
  later(async () => {
    await wait(MESSAGE_MS());
    await missed(await load(call.id));
  });
  return voice(askForMessage(`${lead} Sorry, nobody can take your call just now. If anyone is in danger, hang up and call 999. Otherwise, please say your name and your message after this, and the team will get back to you.`, stepUrl(call, "message")));
}

/** What puts the caller on to Gateway, or null when it can't talk just now. They're told it's an AI first, by the phone network, so it can't be missed out. */
async function toGateway(call: FullCall, lead: string): Promise<Response | null> {
  if (!liveReady()) return null;
  const today = { answeredAt: { gte: new Date(Date.now() - 86_400_000) }, conversation: { installationId: call.conversation.installationId } };
  const [all, theirs] = await Promise.all([
    prisma.gatewayCall.count({ where: today }),
    call.conversation.contact === WITHHELD ? 0 : prisma.gatewayCall.count({ where: { ...today, conversation: { ...today.conversation, contact: call.conversation.contact } } }),
  ]);
  if (all >= PER_DAY() || theirs >= PER_CALLER) {
    console.error(JSON.stringify({ event: "gateway_call_limit", installationId: call.conversation.installationId }));
    return null;
  }
  // The wait for the voice starts now, not when they first rang.
  await prisma.gatewayCall.update({ where: { id: call.id }, data: { status: "RINGING", createdAt: new Date() } });
  return voice(
    say(`${lead} You're about to speak to our AI assistant. It keeps a written note of the call, and you can ask for a person at any time. If anyone is in danger, hang up and call 999.`),
    talkOn(sipAddress(call.id), { seconds: MAX_CALL_S, action: stepUrl(call, "after"), statusUrl: stepUrl(call, "ended") }),
  );
}

/** They rang, and nobody spoke to them. */
async function missed(call: FullCall): Promise<void> {
  const claimed = await prisma.gatewayCall.updateMany({ where: { id: call.id, status: { in: ["OFFICE", "RINGING", "MESSAGE"] } }, data: { status: "ENDED", endedAt: new Date() } });
  if (claimed.count) await handOver(call.conversation, "Missed call: they rang off before anyone answered. Please call back.", false);
}

export const CALL_STEPS = ["office", "office-ended", "message", "after", "ended", "through", "through-ended"] as const;
export type CallStep = (typeof CALL_STEPS)[number];

const minutesOf = (seconds: string | undefined) => Math.ceil((Number(seconds) || 0) / 60);
const nothing = () => new Response(null, { status: 204 });

/** What Twilio asks, and tells us, as a call goes on. */
export async function callStep(call: FullCall, step: CallStep, form: Record<string, string>, later: Later): Promise<Response> {
  const answered = form.DialCallStatus === "completed";

  switch (step) {
    case "office": {
      if (!answered) return call.status === "OFFICE" ? officeMissed(call, "", later) : nothing();
      await officeTook(call, form.DialCallDuration);
      return voice();
    }
    case "office-ended": {
      if (form.CallStatus === "completed") await officeTook(call, form.CallDuration);
      // Not answered. If the caller is still there, the step above moves them on; if not, they've rung off.
      else later(async () => {
        await wait(SETTLE_MS());
        const now = await load(call.id);
        if (now.status === "OFFICE" && !now.officeMissed) await missed(now);
      });
      return nothing();
    }
    case "message":
      return tookMessage(call, (form.SpeechResult ?? "").trim());
    case "after": {
      // The voice never picked up: carry on as if it weren't there.
      if (call.status === "RINGING") {
        const sip = [form.DialCallStatus, form.DialSipResponseCode].filter(Boolean).join(" ");
        if (!call.error) console.error(JSON.stringify({ event: "live_never_arrived", callId: call.id, sip }));
        await prisma.gatewayCall.updateMany({ where: { id: call.id, error: null }, data: { error: `OpenAI never told Gateway about the call${sip ? ` (${sip})` : ""}` } });
        const now = await load(call.id);
        return now.officeMissed ? askMessage(now, "", later) : toOffice(now, "", later);
      }
      const phone = call.next === "OFFICE" ? officePhone(call) : null;
      if (phone) return voice(dialOffice(phone, call.line, stepUrl(call, "through"), stepUrl(call, "through-ended")));
      later(async () => {
        await wait(SETTLE_MS());
        await finish(call.id);
      });
      return voice(say(call.next === "OFFICE" ? "Sorry, I can't put you through just now. A member of the team will call you back. Goodbye." : "Thank you for calling. Goodbye."));
    }
    case "ended":
      // Being put through is still going on, and a voice that never picked up isn't the end.
      if (call.next !== "OFFICE" && call.status === "TALKING") later(async () => {
        await wait(SETTLE_MS());
        await finish(call.id);
      });
      else if (call.status === "RINGING") later(async () => {
        await wait(SETTLE_MS());
        const now = await load(call.id);
        if (now.status === "RINGING" && !now.error) await missed(now);
      });
      return nothing();
    case "through":
    case "through-ended": {
      const through = step === "through" ? answered : form.CallStatus === "completed";
      if (through) {
        await prisma.gatewayCall.updateMany({ where: { id: call.id, status: "TALKING" }, data: { next: "THROUGH" } });
        await payFor(call, "through", minutesOf(step === "through" ? form.DialCallDuration : form.CallDuration));
      }
      later(async () => {
        await wait(SETTLE_MS());
        await finish(call.id);
      });
      if (step === "through-ended") return nothing();
      return through ? voice() : voice(say("Sorry, nobody can take your call just now. A member of the team will call you back. Goodbye."));
    }
  }
}

/** The office answered the call itself: there's nothing left for Gateway to do. */
async function officeTook(call: FullCall, seconds: string | undefined) {
  const claimed = await prisma.gatewayCall.updateMany({ where: { id: call.id, status: "OFFICE" }, data: { status: "ENDED", endedAt: new Date() } });
  if (!claimed.count) return;
  // The first minute was paid for when they rang.
  await payFor(call, "office", minutesOf(seconds) - 1);
  await closeConversation(call.conversation, "Answered by the office", "The office");
}

/** A message left in the caller's own words. */
async function tookMessage(call: FullCall, words: string): Promise<Response> {
  const claimed = await prisma.gatewayCall.updateMany({ where: { id: call.id, status: "MESSAGE" }, data: { status: "ENDED", endedAt: new Date() } });
  if (!claimed.count) return voice();
  const c = call.conversation;
  if (!words) {
    await handOver(c, "Missed call: they didn't leave a message. Please call back.", false);
    return voice(say("I didn't catch a message, but the team will see that you rang. Goodbye."));
  }
  const text = words.slice(0, 2000);
  await addMessage(c.id, "CONTACT", text);
  if (looksLikeEmergency(text)) {
    await handOver(c, `Possible emergency: “${text.slice(0, 200)}”`, true, text.slice(0, 800));
    await addMessage(c.id, "AGENT", EMERGENCY_REPLY);
    return voice(say(EMERGENCY_REPLY));
  }
  await passOn(c, text);
  await closeConversation(c, "Left a message", "Gateway");
  return voice(say("Thank you. I've passed your message to the team. Goodbye."));
}

/** Calls nobody said had ended, such as when someone hung up instead of leaving a message or a server stopped part way. */
export async function finishLost(installationId: string, now = Date.now()): Promise<void> {
  const mine = { conversation: { installationId } };
  const [quiet, talking] = await Promise.all([
    prisma.gatewayCall.findMany({ where: { ...mine, OR: [{ status: { in: ["MESSAGE", "RINGING"] }, createdAt: { lt: new Date(now - 5 * 60_000) } }, { status: "OFFICE", createdAt: { lt: new Date(now - 4 * 3600_000) } }] }, take: 10, select: { id: true } }),
    prisma.gatewayCall.findMany({ where: { ...mine, status: "TALKING", createdAt: { lt: new Date(now - 4 * 3600_000) } }, take: 5, select: { id: true } }),
  ]);
  await Promise.all([...quiet.map(async (c) => missed(await load(c.id))), ...talking.map((c) => finish(c.id))]);
}
