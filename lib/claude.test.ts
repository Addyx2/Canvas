import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { runAgentTurn } from "./gateway/agent";
import { aiAvailable, askClaude, withoutThinking } from "./gateway/claude";

// Claude through Vercel's AI Gateway, with Anthropic direct as the backup,
// against stand-ins for both.

interface Got { auth?: string; key?: string; body: { model: string; providerOptions?: { gateway: Record<string, unknown> }; messages: { role: string; content: unknown }[] } }
const vercel: Got[] = [];
const direct: Got[] = [];
let vercelDown: (n: number) => boolean = () => false;
const servers: Server[] = [];
const thinking = { type: "thinking", thinking: "", signature: "sig" };

before(async () => {
  const start = async (got: Got[], name: string) => {
    const server = createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        got.push({ auth: req.headers.authorization, key: req.headers["x-api-key"] as string | undefined, body: JSON.parse(raw) });
        res.setHeader("Content-Type", "application/json");
        if (got === vercel && vercelDown(got.length)) return void res.writeHead(429).end('{"error":{"message":"No access"}}');
        const last = (JSON.parse(raw) as Got["body"]).messages.at(-1)!;
        const tool = last.content === "take a message";
        const content = tool ? [thinking, { type: "tool_use", id: "tu_1", name: "take_message", input: { name: "Lee", contact: "", for_whom: "", message: "Rang" } }] : [thinking, { type: "text", text: `Hello from ${name}` }];
        res.end(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "x", content, stop_reason: tool ? "tool_use" : "end_turn", usage: { input_tokens: 1, output_tokens: 1 } }));
      });
    });
    await new Promise<void>((d) => server.listen(0, d));
    servers.push(server);
    return `http://localhost:${(server.address() as AddressInfo).port}`;
  };
  process.env.AI_GATEWAY_BASE_URL = await start(vercel, "vercel");
  process.env.ANTHROPIC_BASE_URL = await start(direct, "direct");
});
after(() => servers.forEach((s) => s.close()));
beforeEach(() => {
  vercel.length = direct.length = 0;
  vercelDown = () => false;
  process.env.AI_GATEWAY_API_KEY = "vck_test";
  process.env.ANTHROPIC_API_KEY = "sk-test";
});

const hello = { max_tokens: 100, messages: [{ role: "user" as const, content: "Hello" }] };
const ctx = { serviceName: "Brightwater", about: "", channel: "SMS" as const, caller: null };

test("Vercel answers first, with the privacy rules on every request and never Anthropic's own key", async () => {
  await askClaude(hello);
  assert.equal(direct.length, 0);
  assert.deepEqual([vercel[0]!.auth, vercel[0]!.key, vercel[0]!.body.model], ["Bearer vck_test", undefined, "anthropic/claude-sonnet-5.6"]);
  assert.deepEqual(vercel[0]!.body.providerOptions, { gateway: { zeroDataRetention: true, disallowPromptTraining: true, headquarters: ["GB", "US", "FR", "DE", "NL"] } });
});

test("Anthropic direct works alone, with its own model name", async () => {
  delete process.env.AI_GATEWAY_API_KEY;
  await askClaude(hello);
  assert.deepEqual([vercel.length, direct[0]!.auth, direct[0]!.body.model, direct[0]!.body.providerOptions], [0, "Bearer sk-test", "claude-sonnet-5-6", undefined]);
});

test("if Vercel stops part way through, the backup finishes the turn without the other account's reasoning", async () => {
  vercelDown = (n) => n > 1;
  let ran = 0;
  const turn = await runAgentTurn([], "take a message", ctx, async () => { ran++; return "Passed on."; });
  assert.deepEqual([turn.reply, ran, vercel.length, direct.length], ["Hello from direct", 1, 2, 1]);
  assert.ok(!JSON.stringify(direct[0]!.body.messages).includes('"thinking"'));
  assert.ok(JSON.stringify(direct[0]!.body.messages).includes("tool_use"), "what was done is still there");
});

test("without a backup it tries again, then says so", async () => {
  delete process.env.ANTHROPIC_API_KEY;
  vercelDown = () => true;
  await assert.rejects(askClaude(hello));
  assert.equal(vercel.length, 3);
  delete process.env.AI_GATEWAY_API_KEY;
  assert.equal(aiAvailable(), false);
});

test("reasoning isn't carried from one message to the next, but stays within one", async () => {
  const first = await runAgentTurn([], "take a message", ctx, async () => "Passed on.");
  assert.ok(JSON.stringify(vercel[1]!.body.messages).includes('"thinking"'));
  await runAgentTurn(first.state, "And another thing", ctx, async () => "");
  assert.ok(!JSON.stringify(vercel[2]!.body.messages).includes('"thinking"'));
  assert.deepEqual(withoutThinking([{ role: "assistant", content: [thinking as never] }]), []);
});
