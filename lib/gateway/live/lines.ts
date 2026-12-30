import type { GatewayCall } from "@prisma/client";

/** Something said on a call. `at` is how far into the call, in ms. */
export interface Line {
  who: "caller" | "gateway";
  text: string;
  at: number;
}

export const linesOf = (call: Pick<GatewayCall, "lines">) => call.lines as unknown as Line[];
export const script = (lines: Line[]) => lines.map((l) => `${l.who === "caller" ? "Caller" : "Gateway"}: ${l.text.trim()}`).join("\n");
export const callerWords = (lines: Line[]) => lines.filter((l) => l.who === "caller").map((l) => l.text.trim()).filter(Boolean).join(" ");
/** What was said, as messages in the inbox. */
export const asMessages = (call: Pick<GatewayCall, "lines" | "answeredAt" | "createdAt">) =>
  linesOf(call).filter((l) => l.text.trim()).map((l) => ({
    sender: l.who === "caller" ? ("CONTACT" as const) : ("AGENT" as const),
    body: l.text.trim().slice(0, 4000),
    createdAt: new Date((call.answeredAt ?? call.createdAt).getTime() + l.at),
  }));
