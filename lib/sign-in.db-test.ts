import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";

import { createLocalJWKSet, exportJWK, generateKeyPair, jwtVerify, SignJWT, type JWK } from "jose";

import { completeSignIn, newSignIn, openCookie, sealCookie } from "./aultrum-id";
import { hashPassword } from "./auth";
import { canvasJwks } from "./canvas-key";
import { hashSecret } from "./credentials";
import { prisma } from "./db";
import { isRemoved, passwordProblem, recordSignIn, whoIs } from "./sign-in";

// Signing in with Aultrum ID, against a real database and a stand-in for
// id.aultrum.co.uk: an email address never opens an account by itself.

const run = `t${Date.now()}`;
const mail = (who: string) => `${who}.${run}@example.test`;
let orgId = "";
let server: Server;
let issuer = "";
let claims: Record<string, unknown> = {};
let audience = "aid_canvas";
let signer: CryptoKey;

const make = async (who: string, data: object = {}) =>
  prisma.user.create({ data: { organizationId: orgId, email: mail(who), name: who, passwordHash: await hashPassword("right-password"), ...data } });
const invite = (who: string, data: object = {}) =>
  prisma.invite.create({ data: { organizationId: orgId, email: mail(who), name: who, role: "MEMBER", tokenHash: hashSecret(`${who}-${run}`), invitedBy: "Admin", expiresAt: new Date(Date.now() + 60_000), ...data } });

before(async () => {
  orgId = (await prisma.organization.create({ data: { name: `Sign-in ${run}` } })).id;
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  signer = privateKey as CryptoKey;
  const jwk: JWK = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256" };
  server = createServer(async (req, res) => {
    const answer = (status: number, body: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (req.url === "/jwks") return answer(200, { keys: [jwk] });
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const form = new URLSearchParams(raw);
    // Elements proves who it is with its published key.
    const proof = await jwtVerify(form.get("client_assertion") ?? "", createLocalJWKSet(await canvasJwks()), { issuer: "aid_canvas", audience: `${issuer}/token` }).catch(() => null);
    if (!proof || form.get("code") !== "good" || !form.get("code_verifier")) return answer(400, { error: "invalid_grant" });
    const token = await new SignJWT(claims).setProtectedHeader({ alg: "RS256", kid: "k1" }).setIssuer(issuer).setAudience(audience).setIssuedAt().setExpirationTime("5m").sign(signer);
    return answer(200, { id_token: token });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.AULTRUM_ID_URL = issuer;
});

after(async () => {
  await prisma.organization.delete({ where: { id: orgId } });
  server.close();
  await prisma.$disconnect();
});

test("the code is swapped for a checked ID token", async () => {
  const { pending, url } = newSignIn({ next: "/gateway" });
  const asked = new URL(url).searchParams;
  assert.equal(asked.get("client_id"), "aid_canvas");
  assert.equal(asked.get("code_challenge_method"), "S256");
  assert.match(asked.get("redirect_uri")!, /\/api\/auth\/aultrum\/callback$/);

  claims = { sub: "id_1", email: "Someone@Example.test", nonce: pending.nonce };
  assert.deepEqual(await completeSignIn("good", pending), { sub: "id_1", email: "someone@example.test" });
  await assert.rejects(completeSignIn("used", pending), /invalid_grant/);
  claims = { ...claims, nonce: "someone else's" };
  await assert.rejects(completeSignIn("good", pending), /nonce/);
  claims = { ...claims, nonce: pending.nonce };
  audience = "aid_flowstate";
  await assert.rejects(completeSignIn("good", pending));
  audience = "aid_canvas";
});

test("a cookie only opens for what it was made for, unchanged", async () => {
  const cookie = await sealCookie("aid-link", { sub: "id_1" });
  assert.equal((await openCookie<{ sub: string }>("aid-link", cookie))?.sub, "id_1");
  assert.equal(await openCookie("aid-state", cookie), null);
  assert.equal(await openCookie("aid-link", `${cookie.slice(0, -4)}AAAA`), null);
  assert.equal(await openCookie("aid-link", undefined), null);
});

test("a matching email asks for the password once, then signs straight in", async () => {
  const user = await make("ada");
  const identity = { sub: `ada-${run}`, email: user.email };
  assert.deepEqual(await whoIs(identity, null), { confirm: true });
  assert.equal(await passwordProblem(user, "wrong"), "Incorrect email or password");
  assert.equal(await passwordProblem(user, "right-password"), null);
  await recordSignIn(user, "Linked Aultrum ID and signed in", identity.sub);
  const back = await whoIs({ ...identity, email: mail("changed-at-aultrum") }, null);
  assert.ok("user" in back && back.user.id === user.id);
});

test("guessing the password while linking locks the account, like signing in", async () => {
  const { id } = await make("bea");
  const now = () => prisma.user.findUniqueOrThrow({ where: { id } });
  for (let i = 0; i < 5; i++) await passwordProblem(await now(), "wrong");
  assert.match((await passwordProblem(await now(), "right-password"))!, /Too many failed attempts/);
});

test("nobody without an account is let in, nor anyone who was removed", async () => {
  assert.deepEqual(await whoIs({ sub: `nobody-${run}`, email: mail("nobody") }, null), { problem: "no-account" });
  const gone = await make("cal", { role: "CARER", lockedUntil: new Date("2999-01-01"), aultrumSub: `cal-${run}` });
  assert.ok(isRemoved(gone));
  assert.deepEqual(await whoIs({ sub: `cal-${run}`, email: gone.email }, null), { problem: "no-access" });
  assert.deepEqual(await whoIs({ sub: `cal2-${run}`, email: gone.email }, null), { problem: "no-access" });
  assert.match((await passwordProblem(gone, "right-password"))!, /no longer has access/);
});

test("an invite is accepted with Aultrum ID, once, as the person invited", async () => {
  await invite("dee");
  const identity = { sub: `dee-${run}`, email: mail("dee-personal") };
  const joined = await whoIs(identity, hashSecret(`dee-${run}`));
  assert.ok("user" in joined && joined.joined);
  assert.deepEqual([joined.user.email, joined.user.role, joined.user.aultrumSub], [mail("dee"), "MEMBER", identity.sub]);
  assert.deepEqual(await whoIs({ sub: `other-${run}`, email: mail("other") }, hashSecret(`dee-${run}`)), { problem: "invite-ended" });

  await invite("eve");
  assert.deepEqual(await whoIs(identity, hashSecret(`eve-${run}`)), { problem: "in-use" });
  await invite("ada");
  assert.deepEqual(await whoIs({ sub: `new-${run}`, email: mail("new") }, hashSecret(`ada-${run}`)), { problem: "invite-email" });
  await invite("fay", { expiresAt: new Date(Date.now() - 1) });
  assert.deepEqual(await whoIs({ sub: `fay-${run}`, email: mail("fay") }, hashSecret(`fay-${run}`)), { problem: "invite-ended" });
});
