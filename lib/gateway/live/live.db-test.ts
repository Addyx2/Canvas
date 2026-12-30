import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { after, afterEach, before, test } from "node:test";

import { prisma } from "@/lib/db";

import { callStep, finishLost, incomingCall, load, type CallStep } from "../calls";
import { validWebhook, webhookSignature } from "./openai";
import { incoming, takeOver } from "./session";

// Gateway on the phone, against a real database and stand-ins for OpenAI's
// voice (its webhook, its REST calls and its socket), Claude, Aultrum ID and
// the customer's own system: the office rings unless an admin has said
// otherwise, danger is caught on every word, and nobody who rings is lost.

type Sent = { type: string; content?: string; delegation_id?: string | null };
type Step = { text: string } | { tool: string; input: unknown };

let server: Server;
let orgId = "";
let installationId = "";
const LINE = "+447700900770";
const OFFICE = "+441179000001";

const rest: string[] = [];
const spends: { action: string; quantity: number; key: string }[] = [];
const events: { type: string; data: Record<string, unknown> }[] = [];
let accepted: { session: { type: string; model: string; instructions: string; delegation: unknown } }[] = [];
let sockets: { session: string; socket: Socket; sent: Sent[]; open: boolean }[] = [];
let thinking: Step[] = [];
let prompts: string[] = [];
let offered: string[][] = [];
let sums = { summary: "They asked a question.", needsPerson: "" };
let down = false;
let refuse = false;

const pending: Promise<unknown>[] = [];
const later = (work: () => Promise<unknown>) => void pending.push(work());
const settle = async () => { while (pending.length) await Promise.all(pending.splice(0)); };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(what: string, look: () => T | Promise<T>): Promise<NonNullable<T>> {
  for (let i = 0; i < 200; i++) {
    const got = await look();
    if (got) return got as NonNullable<T>;
    await wait(25);
  }
  throw new Error(`Waited too long for ${what}`);
}

/** A frame from the server, which isn't masked. */
function frame(text: string): Buffer {
  const body = Buffer.from(text);
  const head = body.length < 126 ? Buffer.from([0x81, body.length]) : Buffer.from([0x81, 126, body.length >> 8, body.length & 255]);
  return Buffer.concat([head, body]);
}

/** The text frames a client has sent, which are masked. */
function reader(on: (text: string) => void, bye: () => void) {
  let buffer = Buffer.alloc(0);
  return (data: Buffer) => {
    buffer = Buffer.concat([buffer, data]);
    while (buffer.length >= 6) {
      let size = buffer[1]! & 127;
      let at = 2;
      if (size === 126) { size = buffer.readUInt16BE(2); at = 4; }
      if (buffer.length < at + 4 + size) return;
      const mask = buffer.subarray(at, at + 4);
      const body = Buffer.from(buffer.subarray(at + 4, at + 4 + size).map((b, i) => b ^ mask[i % 4]!));
      if ((buffer[0]! & 15) === 1) on(body.toString());
      if ((buffer[0]! & 15) === 8) bye();
      buffer = buffer.subarray(at + 4 + size);
    }
  };
}

before(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", async () => {
      const url = req.url!;
      const json = (o: unknown, status = 200) => void res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(o));
      if (url.startsWith("/api/live/")) {
        const work = await takeOver(url.split("/")[3]!, JSON.parse(raw).relay, Date.now());
        if (work) pending.push(work());
        return void res.writeHead(work ? 204 : 404).end();
      }
      if (url.startsWith("/v1/messages")) {
        const ask = JSON.parse(raw) as { messages: unknown[]; tools?: { name: string }[]; output_config: { format?: unknown } };
        let step: Step;
        if (ask.output_config.format) step = { text: JSON.stringify(sums) };
        else {
          prompts.push(JSON.stringify(ask.messages));
          offered.push((ask.tools ?? []).map((t) => t.name));
          step = thinking.shift() ?? { text: "I've checked that for you." };
        }
        const content = "tool" in step ? [{ type: "tool_use", id: `tu_${Math.random().toString(36).slice(2)}`, name: step.tool, input: step.input }] : [{ type: "text", text: step.text }];
        return json({ id: "msg", type: "message", role: "assistant", model: "test", content, stop_reason: "tool" in step ? "tool_use" : "end_turn", usage: { input_tokens: 1, output_tokens: 1 } });
      }
      if (url === "/api/v1/allowance/spend") {
        spends.push(JSON.parse(raw));
        return refuse ? json({ reason: "empty", message: "No credits" }, 402) : json({ ok: true, enforced: true });
      }
      if (url === "/events") {
        events.push(JSON.parse(raw));
        return json({});
      }
      const live = /\/live\/sessions\/([^/]+)\/(\w+)$/.exec(url);
      if (live) {
        rest.push(`${live[2]} ${live[1]}`);
        if (live[2] === "accept") accepted.push(JSON.parse(raw));
        if (live[2] === "hangup") say(live[1]!, { type: "session.closed", reason: "close_requested" });
        return void res.writeHead(down ? 500 : 200).end();
      }
      json({ sid: "SMx" });
    });
  });
  server.on("upgrade", (req, socket: Socket) => {
    assert.equal(req.headers.authorization, "Bearer test-key");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash("sha1").update(`${req.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64")}\r\n\r\n`);
    const line = { session: req.url!.split("/").at(-2)!, socket, sent: [] as Sent[], open: true };
    socket.on("data", reader((t) => line.sent.push(JSON.parse(t)), () => { line.open = false; socket.end(Buffer.from([0x88, 0])); }));
    socket.on("close", () => (line.open = false));
    socket.on("end", () => (line.open = false));
    socket.on("error", () => undefined);
    sockets.push(line);
  });
  await new Promise<void>((done) => server.listen(0, done));
  const here = `http://localhost:${(server.address() as AddressInfo).port}`;
  Object.assign(process.env, {
    APP_URL: here, AULTRUM_ID_URL: here, TWILIO_API_BASE: here, ANTHROPIC_BASE_URL: here, ANTHROPIC_API_KEY: "test-key",
    OPENAI_BASE_URL: `${here}/v1`, OPENAI_API_KEY: "test-key", OPENAI_PROJECT_ID: "proj_test", OPENAI_WEBHOOK_SECRET: `whsec_${Buffer.from("secret").toString("base64")}`,
    LIVE_GOODBYE_MS: "20", LIVE_SETTLE_MS: "40", LIVE_999_MS: "150", GATEWAY_MESSAGE_MS: "150",
  });
  orgId = (await prisma.organization.create({ data: { name: "Live Test Org" } })).id;
  const p = await prisma.platform.create({ data: { organizationId: orgId, name: "Outside system", clientId: `pl_live_${crypto.randomUUID()}`, secretHash: "x", webhookSecret: "whsec", webhookUrl: `${here}/events` } });
  installationId = (await prisma.installation.create({ data: { organizationId: orgId, platformId: p.id, moduleKey: "gateway", tenantId: "t", tenantName: "Brightwater Care" } })).id;
  await prisma.gatewayPerson.create({ data: { installationId, personId: "staff-ada", name: "Ada Carer", phone: "+447700900701", kind: "carer" } });
});

const answersPhone = async (calls: "office" | "missed" | "gateway" | undefined, onCallPhone = OFFICE) => {
  await prisma.installation.update({ where: { id: installationId }, data: { settings: { gateway: { ...(calls ? { calls } : {}), onCallPhone, about: "Open 9 to 5.", urgentSms: false } } } });
};

afterEach(async () => {
  for (const s of new Set(sockets.map((x) => x.session))) say(s, { type: "session.closed", reason: "remote_hangup" });
  await settle();
  for (const s of sockets) s.socket.destroy();
  sockets = [];
  accepted = [];
  thinking = [];
  prompts = [];
  offered = [];
  events.length = spends.length = rest.length = 0;
  sums = { summary: "They asked a question.", needsPerson: "" };
  down = refuse = false;
});

after(async () => {
  await prisma.organization.delete({ where: { id: orgId } });
  await prisma.$disconnect();
  server.closeAllConnections();
  server.close();
});

let n = 0;
let ms = 0;
function say(session: string, e: Record<string, unknown>, to = sockets.filter((s) => s.session === session && s.open)) {
  const text = frame(JSON.stringify({ event_id: `e${++n}`, ...e }));
  for (const s of to) s.socket.write(text);
}
const heard = (session: string, delta: string, who: "input" | "output" = "input") => say(session, { type: `session.${who}_transcript.delta`, delta, start_ms: (ms += 100), end_ms: ms + 90 });
const ask = (session: string, id: string) => say(session, { type: "session.delegation.created", delegation: { id, target: "client" } });
const bye = async (session: string) => { say(session, { type: "session.closed", reason: "remote_hangup" }); await settle(); };
const step = async (id: string, s: CallStep, form: Record<string, string> = {}) => (await callStep(await load(id), s, form, later)).text();
const creds = { accountSid: "AC", authToken: "x", phoneNumber: LINE, aultrum: false };
const ring = async (from: string) => (await incomingCall(await prisma.installation.findUniqueOrThrow({ where: { id: installationId } }), creds, { From: from, CallSid: `CA${++n}` }, later)).text();
const callId = (xml: string) => /x-call=(\w+)/.exec(xml)?.[1] ?? /[?]c=(\w+)/.exec(xml)?.[1] ?? "";
const arrives = (id: string, session: string, startedAt = Date.now()) => incoming({ type: "live.transport.incoming", data: { session_id: session, sip_headers: [{ name: "X-Call", value: id }] } }, startedAt, later);
const sentTo = (session: string, type: string) => sockets.filter((s) => s.session === session).flatMap((s) => s.sent).filter((s) => s.type === `session.${type}.append`);
const row = (id: string) => prisma.gatewayCall.findUniqueOrThrow({ where: { id }, include: { conversation: { include: { messages: { orderBy: { createdAt: "asc" } } } } } });

/** Someone rings, and Gateway picks up. */
async function answered(from: string, startedAt?: number) {
  const id = callId(await ring(from));
  const session = `live_${id}`;
  await arrives(id, session, startedAt);
  await until("the greeting", () => sockets.find((s) => s.session === session)?.sent.length);
  return { id, session };
}

test("OpenAI's webhook has to be signed, recent and unchanged", () => {
  const now = Math.floor(Date.now() / 1000);
  const headers = (at: number, sig = webhookSignature("w1", String(at), "{}")) => new Headers({ "webhook-id": "w1", "webhook-timestamp": String(at), "webhook-signature": `v1,old v1,${sig}` });
  assert.ok(validWebhook(headers(now), "{}"));
  assert.ok(!validWebhook(headers(now), '{"a":1}'));
  assert.ok(!validWebhook(headers(now - 600), "{}"));
  assert.ok(!validWebhook(headers(now, "nope"), "{}"));
});

test("until an admin says otherwise the office rings, and no AI speaks to anyone", async () => {
  await answersPhone(undefined);
  const xml = await ring("+447700900710");
  assert.match(xml, new RegExp(`callerId="\\${LINE}"[\\s\\S]*>\\${OFFICE}</Number>`));
  assert.doesNotMatch(xml, /<Sip|AI/);
  const id = callId(xml);
  assert.match(await step(id, "office", { DialCallStatus: "completed", DialCallDuration: "130" }), /<Response><Hangup\/>/);
  await step(id, "office-ended", { CallStatus: "completed", CallDuration: "130" });
  const c = await row(id);
  assert.deepEqual([c.status, c.conversation.status, c.conversation.summary], ["ENDED", "CLOSED", "Answered by the office"]);
  assert.deepEqual(spends.map((s) => s.quantity), [1, 2], "three minutes, paid for once");
});

test("when nobody at the office answers they leave a message, which goes to the team in their words", async () => {
  await answersPhone("office");
  const id = callId(await ring("+447700900711"));
  assert.match(await step(id, "office", { DialCallStatus: "no-answer" }), /<Gather[\s\S]*call 999[\s\S]*your message/);
  assert.match(await step(id, "message", { SpeechResult: "It's Jo, please ring about Tuesday" }), /passed your message/);
  await settle();
  const c = (await row(id)).conversation;
  assert.deepEqual([c.status, c.followUp, c.messages[0]!.body], ["CLOSED", true, "It's Jo, please ring about Tuesday"]);
  assert.deepEqual(events.map((e) => e.type), ["gateway.message.left", "gateway.call.completed"]);
  assert.equal(prompts.length, 0, "no AI");
});

test("a message about danger is told to call 999 and is urgent", async () => {
  await answersPhone("office", "");
  const id = callId(await ring("+447700900712"));
  assert.match(await step(id, "message", { SpeechResult: "Mum's got chest pains" }), /call 999 now/);
  const c = (await row(id)).conversation;
  assert.deepEqual([c.status, c.intent], ["NEEDS_PERSON", "EMERGENCY"]);
});

test("someone who rings off before anyone answers is a missed call", async () => {
  await answersPhone("office");
  const ringing = callId(await ring("+447700900713"));
  await step(ringing, "office-ended", { CallStatus: "no-answer" });
  const asked = callId(await ring("+447700900714"));
  await step(asked, "office", { DialCallStatus: "busy" });
  await settle();
  for (const id of [ringing, asked]) {
    const c = await row(id);
    assert.deepEqual([c.status, c.conversation.status], ["ENDED", "NEEDS_PERSON"]);
    assert.match(c.conversation.handoverReason!, /^Missed call/);
  }
});

test("a caller is told it's an AI first, asks something, and the enquiry reaches the team", async () => {
  await answersPhone("gateway");
  const xml = await ring("+447700900715");
  assert.match(xml, /<Say[^>]*>[^<]*our AI assistant\. It keeps a written note of the call, and you can ask for a person[^<]*999\.<\/Say><Dial[^>]*timeLimit="900"[^>]*><Sip[^>]*>sip:proj_test@sip\.api\.openai\.com;secure=true\?x-call=\w+<\/Sip>/);
  const id = callId(xml);
  const session = `live_${id}`;
  await arrives(id, session);
  await arrives(id, session);
  assert.equal(accepted.length, 1, "answered once, however often OpenAI says so");
  await until("the greeting", () => sentTo(session, "instructions").length);
  assert.deepEqual([accepted[0]!.session.type, accepted[0]!.session.model, accepted[0]!.session.delegation], ["live", "gpt-live-1.2", { type: "client" }]);
  assert.match(accepted[0]!.session.instructions, /Brightwater Care[\s\S]*can't book, change or cancel anything/);
  heard(session, "Hello, how can I help?", "output");
  heard(session, "I'm Sam, I'd like");
  heard(session, " care for my dad.");
  thinking = [{ tool: "take_enquiry", input: { name: "Sam", contact: "", organisation: "", topic: "home care for his dad", details: "Wants care for his dad" } }, { text: "I've passed that on." }];
  ask(session, "d1");
  ask(session, "d1");
  await until("the answer", () => sentTo(session, "commentary").length);
  assert.deepEqual(sentTo(session, "commentary").map((s) => [s.delegation_id, s.content]), [["d1", "I've passed that on."]]);
  assert.match(prompts[0]!, /Caller: I'm Sam, I'd like care for my dad\./);
  assert.ok(!offered.flat().includes("close_conversation") && !offered.flat().includes("report_absence"));
  await bye(session);
  const c = await row(id);
  assert.deepEqual([c.status, c.lines, c.conversation.status, c.conversation.intent, c.conversation.followUp, c.conversation.summary], ["ENDED", [], "CLOSED", "ENQUIRY", true, "They asked a question."]);
  assert.deepEqual(c.conversation.messages.map((m) => [m.sender, m.body]), [["AGENT", "Hello, how can I help?"], ["CONTACT", "I'm Sam, I'd like care for my dad."]]);
  assert.deepEqual(events.map((e) => e.type), ["gateway.enquiry.received", "gateway.call.completed"]);
  assert.equal((events[1]!.data.transcript as unknown[]).length, 2);
});

test("a caller left without an answer is for the team to follow up", async () => {
  await answersPhone("gateway");
  const { id, session } = await answered("+447700900716");
  heard(session, "Do you cover Bath?");
  sums = { summary: "They asked about Bath and weren't told.", needsPerson: "Tell them whether you cover Bath." };
  await until("it to be kept", async () => { heard(session, " Hello?"); return true; });
  await bye(session);
  const c = (await row(id)).conversation;
  assert.deepEqual([c.status, c.followUp], ["CLOSED", true]);
  assert.match(String(events.find((e) => e.type === "gateway.message.left")?.data.message), /whether you cover Bath/);
});

test("danger is caught mid-sentence: 999 at once, the team told during the call, and told again if it isn't said", async () => {
  await answersPhone("gateway");
  const { id, session } = await answered("+447700900717");
  heard(session, "Hi, it's about my mum, she's ");
  heard(session, "not brea");
  await wait(60);
  assert.ok(!sentTo(session, "instructions").some((s) => s.content?.includes("nine nine nine")));
  heard(session, "thing properly");
  const order = () => sentTo(session, "instructions").filter((s) => s.content?.includes("call nine nine nine now"));
  await until("the warning", () => order().length);
  await until("the team to know", () => events.some((e) => e.type === "gateway.handover.requested" && e.data.urgent));
  assert.equal((await row(id)).status, "TALKING", "while they're still on the line");
  await until("the second warning", () => order().length === 2);
  await bye(session);
  const c = (await row(id)).conversation;
  assert.deepEqual([c.status, c.intent], ["NEEDS_PERSON", "EMERGENCY"], "stays open until someone closes it");
  assert.equal(events.filter((e) => e.type === "gateway.handover.requested").length, 1);
});

test("once 999 has been said, it isn't said again", async () => {
  await answersPhone("gateway");
  const { session } = await answered("+447700900718");
  heard(session, "He's collapsed");
  await until("the warning", () => sentTo(session, "instructions").some((s) => s.content?.includes("call nine nine nine now")));
  heard(session, "Please hang up and call 999 now.", "output");
  await wait(250);
  assert.equal(sentTo(session, "instructions").filter((s) => s.content?.includes("call nine nine nine now")).length, 1);
});

test("asking for a person rings the office, and says so when nobody answers", async () => {
  await answersPhone("gateway");
  const { id, session } = await answered("+447700900719");
  heard(session, "Can I talk to someone please?");
  thinking = [{ tool: "hand_over", input: { reason: "Wants to talk about an invoice", urgent: false } }, { text: "I'm putting you through now." }];
  ask(session, "p1");
  await until("the hang up", () => rest.includes(`hangup ${session}`));
  assert.match(await step(id, "after", { DialCallStatus: "completed" }), new RegExp(`>\\${OFFICE}</Number>`));
  await step(id, "ended", { CallStatus: "completed" });
  assert.equal((await row(id)).status, "TALKING", "being put through isn't the end");
  assert.match(await step(id, "through", { DialCallStatus: "no-answer" }), /nobody can take your call/);
  await settle();
  const c = (await row(id)).conversation;
  assert.deepEqual([c.status, c.handoverReason], ["NEEDS_PERSON", "Asked for a person, but nobody answered: Wants to talk about an invoice"]);
});

test("put through to the office, the call is done", async () => {
  await answersPhone("gateway");
  const { id, session } = await answered("+447700900720");
  heard(session, "A person please");
  thinking = [{ tool: "hand_over", input: { reason: "Asked for a person", urgent: false } }, { text: "Putting you through." }];
  ask(session, "p2");
  await until("the hang up", () => rest.includes(`hangup ${session}`));
  await step(id, "after");
  await step(id, "through", { DialCallStatus: "completed", DialCallDuration: "61" });
  await step(id, "through-ended", { CallStatus: "completed", CallDuration: "61" });
  await settle();
  const c = (await row(id)).conversation;
  assert.equal(c.status, "CLOSED");
  assert.match(c.summary!, /Put through to the office/);
  assert.deepEqual([...new Set(spends.filter((s) => s.key.endsWith(":through")).map((s) => s.quantity))], [2]);
});

test("Gateway takes the call when the office doesn't answer, if that's what was chosen", async () => {
  await answersPhone("missed");
  const xml = await ring("+447700900701");
  assert.doesNotMatch(xml, /<Sip/);
  const id = callId(xml);
  const next = await step(id, "office", { DialCallStatus: "no-answer" });
  assert.match(next, /our AI assistant[\s\S]*<Sip/);
  const session = `live_${id}`;
  await arrives(id, session);
  await until("the greeting", () => sentTo(session, "instructions").length);
  heard(session, "I can't do tomorrow's seven am");
  thinking = [{ tool: "report_absence", input: { date: "2026-12-31", when: "tomorrow's 7am", reason: "" } }, { text: "The office has been told." }];
  ask(session, "a1");
  await until("the answer", () => sentTo(session, "commentary").length);
  assert.equal(events.find((e) => e.type === "gateway.absence.reported")?.data.personId, "staff-ada");
  await bye(session);
  assert.equal((await row(id)).conversation.contactName, "Ada Carer");
});

test("if OpenAI won't take the call the office rings, and then they can leave a message", async () => {
  await answersPhone("gateway");
  down = true;
  const id = callId(await ring("+447700900721"));
  await arrives(id, `live_${id}`);
  await step(id, "ended", { CallStatus: "failed" });
  assert.match(await step(id, "after", { DialCallStatus: "failed", DialSipResponseCode: "486" }), new RegExp(`>\\${OFFICE}</Number>`));
  assert.match(await step(id, "office", { DialCallStatus: "no-answer" }), /<Gather/);
  await step(id, "message", { SpeechResult: "Please ring me back" });
  await settle();
  const c = await row(id);
  assert.match(c.error!, /500/);
  assert.deepEqual([c.conversation.followUp, c.conversation.status], [true, "CLOSED"]);
});

test("without OpenAI's keys, calls ring the office whatever was chosen", async () => {
  await answersPhone("gateway");
  const key = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  try {
    assert.match(await ring("+447700900722"), new RegExp(`>\\${OFFICE}</Number>`));
  } finally {
    process.env.OPENAI_API_KEY = key;
  }
});

test("the office's phone, diverted to Gateway's number, is engaged rather than answered again", async () => {
  assert.match(await ring(LINE), /<Reject reason="busy"\/>/);
});

test("someone with their number withheld has to give one before it's passed on", async () => {
  await answersPhone("gateway");
  const { id, session } = await answered("+266696687");
  heard(session, "Tell Kim I rang");
  thinking = [{ tool: "take_message", input: { name: "Lee", contact: "", for_whom: "Kim", message: "Rang" } }, { text: "What number can they ring you on?" }];
  ask(session, "w1");
  await until("the answer", () => sentTo(session, "commentary").length);
  assert.match(prompts[1]!, /number is withheld/);
  const c = (await row(id)).conversation;
  assert.deepEqual([c.contact, c.followUp], ["Number withheld", false]);
});

test("one server hands a call to the next without losing or repeating anything", async () => {
  await answersPhone("gateway");
  const { id, session } = await answered("+447700900723", Date.now() - 230_000);
  heard(session, "Do you do nights?");
  await until("the next server", () => sockets.length === 2);
  await until("the first to let go", () => !sockets[0]!.open);
  heard(session, " And weekends?");
  thinking = [{ text: "Yes, both." }];
  ask(session, "h1");
  await until("the answer", () => sentTo(session, "commentary").length);
  await wait(50);
  assert.equal(sentTo(session, "commentary").length, 1);
  await bye(session);
  assert.deepEqual((await row(id)).conversation.messages.map((m) => m.body), ["Do you do nights? And weekends?"]);
});

test("each minute is paid for as it starts, and without credits the caller goes to the office", async () => {
  await answersPhone("gateway");
  const id = callId(await ring("+447700900724"));
  const session = `live_${id}`;
  await arrives(id, session);
  await until("the greeting", () => sentTo(session, "instructions").length);
  await bye(session);
  assert.deepEqual(spends.map((s) => s.quantity), [1]);

  // A server takes over a call that's in its third minute, with nothing left to pay for it.
  const two = await answered("+447700900725");
  await prisma.gatewayCall.update({ where: { id: two.id }, data: { answeredAt: new Date(Date.now() - 125_000), relay: "r1" } });
  refuse = true;
  const work = await takeOver(two.id, "r1", Date.now());
  await prisma.gatewayCall.update({ where: { id: two.id }, data: { holder: "r1" } });
  pending.push(work!());
  await until("the office", () => rest.includes(`hangup ${two.session}`));
  assert.ok(sentTo(two.session, "instructions").some((s) => s.content?.includes("I have to stop there")));
  assert.ok(spends.some((s) => s.key.endsWith(`${two.id}:2`)));
  assert.equal((await row(two.id)).next, "OFFICE");
});

test("a call nobody said had ended is found later", async () => {
  await answersPhone("office");
  const id = callId(await ring("+447700900726"));
  await prisma.gatewayCall.update({ where: { id }, data: { createdAt: new Date(Date.now() - 5 * 3600_000) } });
  await finishLost(installationId);
  assert.match((await row(id)).conversation.handoverReason!, /^Missed call/);
});
