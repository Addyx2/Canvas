import Anthropic from "@anthropic-ai/sdk";
import type { BetaMessage, BetaMessageParam, MessageCreateParamsNonStreaming } from "@anthropic-ai/sdk/resources/beta/messages/messages";

// How Gateway reaches Claude: through Vercel's AI Gateway when it has a key,
// the same as Flowstate, with Anthropic direct as the backup when there's a
// key for that too. Either works alone.

const MODEL = "claude-sonnet-5.6";
const DIRECT_MODEL = "claude-sonnet-5-6";

/** Sent with every request to Vercel, so it isn't a setting: keeps nothing, trains on nothing, and the company is based in one of these countries. If none can answer, it fails. */
const PRIVACY = {
  zeroDataRetention: true,
  disallowPromptTraining: true,
  headquarters: ["GB", "US", "FR", "DE", "NL"],
};

const vercelKey = () => process.env.AI_GATEWAY_API_KEY?.trim();
const directKey = () => Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

/** Gateway uses Claude when the deployment has credentials; otherwise it falls back to simple rules. */
export const aiAvailable = () => Boolean(vercelKey() || directKey());

/** What was said and done, without the reasoning behind it: that only stays valid for the same account and the same instructions, and these change with the date and the organisation's details. */
export function withoutThinking(messages: BetaMessageParam[]): BetaMessageParam[] {
  return messages.flatMap((m) => {
    if (m.role !== "assistant" || typeof m.content === "string") return [m];
    const content = m.content.filter((b) => b.type !== "thinking" && b.type !== "redacted_thinking");
    return content.length ? [{ ...m, content }] : [];
  });
}

type Ask = Omit<MessageCreateParamsNonStreaming, "model" | "betas" | "fallbacks" | "stream">;

export interface Answer {
  message: BetaMessage;
  /** The backup answered, so the rest of the turn stays with it. */
  direct: boolean;
}

export async function askClaude(ask: Ask, opts: { direct?: boolean } = {}): Promise<Answer> {
  // On a policy decline, the API retries on a fallback model.
  const common = { ...ask, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const };
  const key = vercelKey();
  if (key && !(opts.direct && directKey())) {
    const client = new Anthropic({
      baseURL: process.env.AI_GATEWAY_BASE_URL?.trim() || "https://ai-gateway.vercel.sh",
      authToken: key,
      // Anthropic's own key never goes to Vercel.
      apiKey: null,
      // Someone may be waiting on the phone, so with a backup there's no second try here.
      maxRetries: directKey() ? 0 : 2,
      timeout: directKey() ? 15_000 : 25_000,
    });
    try {
      const params = { ...common, model: `anthropic/${MODEL}`, providerOptions: { gateway: PRIVACY } };
      return { message: await client.beta.messages.create(params), direct: false };
    } catch (error) {
      if (!directKey()) throw error;
      console.error(JSON.stringify({ event: "ai_gateway_failed", error: String(error).slice(0, 300) }));
    }
  }
  const message = await new Anthropic({ maxRetries: 2, timeout: 25_000 }).beta.messages.create({
    ...common,
    model: DIRECT_MODEL,
    // Reasoning from the other account can't be read here.
    messages: key && !opts.direct ? withoutThinking(ask.messages) : ask.messages,
  });
  return { message, direct: true };
}
