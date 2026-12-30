import { prisma } from "../../db";
import { runAgentTurn, type ToolRunner } from "../agent";
import { alertTeam } from "../alerts";
import { load, officePhone, serviceOf, settingsOf, WITHHELD, type FullCall } from "../calls";
import { handOver, toolRunner } from "../conversations";
import { script, type Line } from "./lines";

// The thinking behind a phone call. The voice asks for help; Claude reads the
// call so far, answers from what the organisation has written or takes the
// details with the same tools as texts and web chat, and gives back what to
// say. The caller is a stranger and a caller's number can be faked, so nothing
// here reads anything back about anyone, and nothing is ever booked.

const THINK_MS = 40_000;
const NO_NUMBER = "Their number is withheld. Ask for a number to ring them on, then try again.";

export interface Thought {
  say: string;
  putThrough: boolean;
}

function callTools(call: FullCall, ctx: { putThrough: boolean; done: string[] }): ToolRunner {
  const c = call.conversation;
  const usual = toolRunner(c, {});
  return async (name, input) => {
    if (name === "hand_over") {
      const i = input as { reason: string; urgent: boolean };
      const now = await prisma.gatewayConversation.findUniqueOrThrow({ where: { id: c.id }, select: { intent: true } });
      // The team hears about danger at once, whether or not the office answers.
      if (i.urgent && now.intent !== "EMERGENCY") await handOver(c, i.reason, true);
      else await prisma.gatewayConversation.update({ where: { id: c.id }, data: { handoverReason: i.reason } });
      if (!officePhone(call)) {
        if (!i.urgent) await handOver(c, i.reason, false);
        ctx.done.push("I've asked a member of the team to call you back.");
        return "Nobody can be rung from here, so the team has been asked to call them back. Tell them that.";
      }
      ctx.putThrough = true;
      return "Tell them you're putting them through now, and nothing else.";
    }
    if ((name === "take_enquiry" || name === "take_message") && c.contact === WITHHELD && !(input as { contact: string }).contact.trim()) return NO_NUMBER;
    const said = await usual(name, input);
    ctx.done.push("I've passed that to the team.");
    return said;
  };
}

/** Does what the caller has just asked for, and gives back what to tell them. */
export async function think(callId: string, lines: Line[]): Promise<Thought> {
  const call = await load(callId);
  const { installationId, personId } = call.conversation;
  const caller = personId ? await prisma.gatewayPerson.findUnique({ where: { installationId_personId: { installationId, personId } } }) : null;
  const ctx = { putThrough: false, done: [] as string[] };
  const failed = "I couldn't look into that just now. I can pass a message to the team instead: what should I tell them, and what's your name?";
  let late: ReturnType<typeof setTimeout> | undefined;
  const reply = await Promise.race([
    runAgentTurn([], `The call so far:\n\n${script(lines).slice(-12_000)}\n\nDeal with what the caller needs now, and return what to tell them.`, { serviceName: serviceOf(call), about: settingsOf(call).about, channel: "VOICE", caller }, callTools(call, ctx)).then((t) => t.reply),
    new Promise<never>((_, fail) => (late = setTimeout(() => fail(new Error("took too long")), THINK_MS))),
  ]).catch((error) => {
    console.error(JSON.stringify({ event: "live_think_failed", callId, error: String(error).slice(0, 300) }));
    return ctx.putThrough ? "I'm putting you through now." : (ctx.done.at(-1) ?? failed);
  });
  clearTimeout(late);
  return { say: reply.slice(0, 1200), putThrough: ctx.putThrough };
}

/** The caller's words sounded like danger: the team is told now, not when the call ends. */
export async function raiseAlarm(callId: string, words: string): Promise<void> {
  const { conversation: c } = await load(callId);
  if (c.intent === "EMERGENCY") return;
  await handOver(c, `Possible emergency on a call: “${words.slice(-200)}”`, true, words.slice(-800));
}

/** Something left over from a call that nobody has been told about yet. */
export function tellTeam(call: FullCall, what: string) {
  alertTeam(call.conversation, { kind: "message", name: call.conversation.contactName, headline: "After a call", details: what });
}
