import type { Prisma } from "@prisma/client";

import { prisma } from "../../db";
import { emitEvent } from "../../webhooks";
import { sumUpCall } from "../agent";
import { load, serviceOf } from "../calls";
import { closeConversation, handOver } from "../conversations";
import { asMessages, callerWords, linesOf, script } from "./lines";
import { tellTeam } from "./think";

/** A call Gateway talked on is over: what was said becomes its conversation, and anything left to do goes to the team. Happens once, whoever notices first. */
export async function finish(id: string): Promise<void> {
  const claimed = await prisma.gatewayCall.updateMany({ where: { id, status: "TALKING" }, data: { status: "ENDED", endedAt: new Date(), relay: null } });
  if (!claimed.count) return;
  const call = await load(id);
  const c = call.conversation;
  const lines = linesOf(call);
  const words = callerWords(lines);
  await prisma.$transaction([
    prisma.gatewayMessage.createMany({ data: asMessages(call).map((m) => ({ ...m, conversationId: c.id })) }),
    // Kept once, as messages.
    prisma.gatewayCall.update({ where: { id }, data: { lines: [] as Prisma.InputJsonValue } }),
    prisma.gatewayConversation.update({ where: { id: c.id }, data: { lastMessageAt: new Date() } }),
  ]);
  const through = call.next === "THROUGH";
  if (!words && !through && call.next !== "OFFICE") return closeConversation(c, "Rang off without saying anything", "Gateway");

  const sum = words ? await sumUpCall(script(lines), serviceOf(call)) : null;
  const summary = [sum?.summary ?? c.summary ?? words.slice(0, 300), through ? "Put through to the office." : ""].filter(Boolean).join(" ") || "A phone call";
  // Someone may be in danger, or a person has been asked for already: it stays open until someone closes it.
  const now = await prisma.gatewayConversation.update({ where: { id: c.id }, data: { summary } });
  if (now.status !== "WITH_AI") return;
  if (call.next === "OFFICE") return handOver(now, now.handoverReason ? `Asked for a person, but nobody answered: ${now.handoverReason}` : "Asked for a person, but nobody answered", false);

  // Once they've spoken to the office, only what Gateway took down is still to do.
  const left = through || now.followUp ? "" : sum ? sum.needsPerson : "Gateway couldn't sum the call up. Read what was said";
  if (left) {
    await prisma.gatewayConversation.update({ where: { id: c.id }, data: { followUp: true, followUpDoneAt: null } });
    tellTeam(call, `${left}.\n\n${summary}`);
    await emitEvent(c.installationId, "gateway.message.left", { conversationId: c.id, channel: "voice", contact: c.contact, contactName: c.contactName, personId: c.personId, name: c.contactName, reachOn: c.contact, forWhom: null, message: `${left}. ${summary}`.slice(0, 800) });
  }
  await closeConversation(now, summary, "Gateway");
}
