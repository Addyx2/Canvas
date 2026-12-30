import { createHash, randomBytes } from "node:crypto";

import { createRemoteJWKSet, jwtVerify, SignJWT, type JWTPayload } from "jose";

import { clientAssertion } from "./canvas-key";
import { authSecret } from "./secret";
import { appUrl } from "./utils";

// Aultrum ID (id.aultrum.co.uk) is one account across Aultrum's products.
// Elements signs people in with it (OpenID Connect, authorization code with
// PKCE), says who belongs to which organisation, and spends from Allowances.
// Nothing to set up: Elements is its client aid_canvas and signs its requests
// with its own key, published at /.well-known/jwks.json.

const live = process.env.NODE_ENV === "production" && process.env.AULTRUM_LOCAL !== "1";
const issuer = () => (process.env.AULTRUM_ID_URL ?? (live ? "https://id.aultrum.co.uk" : "")).replace(/\/+$/, "");
const CLIENT_ID = "aid_canvas";

/** A request to Aultrum ID's product API. Null when it can't be reached or isn't set up. */
export async function aultrumApi<T>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<{ status: number; json: T } | null> {
  if (!issuer()) return null;
  try {
    const res = await fetch(`${issuer()}/api/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${await clientAssertion(CLIENT_ID, `${issuer()}/api/v1`)}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(6_000),
    });
    return { status: res.status, json: (await res.json().catch(() => ({}))) as T };
  } catch (error) {
    console.error(JSON.stringify({ event: "aultrum_id_api_failed", path, error: String(error) }));
    return null;
  }
}

let reachable: { ok: boolean; at: number } | null = null;

/** Whether to offer the button: Aultrum ID is set up and answering (asked at most once a minute). */
export async function aultrumIdAvailable(): Promise<boolean> {
  if (!issuer()) return false;
  if (reachable && Date.now() - reachable.at < 60_000) return reachable.ok;
  const ok = await fetch(`${issuer()}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(2_000) }).then((r) => r.ok, () => false);
  reachable = { ok, at: Date.now() };
  return ok;
}

// ---------------------------------------------------------------- signed cookies

export const STATE_COOKIE = "canvas_aid_state";
export const LINK_COOKIE = "canvas_aid_link";
export const COOKIE_SECONDS = 600;

export type Purpose = "aid-state" | "aid-link";
const cookieKey = async () => new TextEncoder().encode(await authSecret());

/** A signed value for a cookie, good for ten minutes and only for what it was made for. */
export async function sealCookie(purpose: Purpose, value: object): Promise<string> {
  return new SignJWT(value as JWTPayload).setProtectedHeader({ alg: "HS256" }).setAudience(purpose).setExpirationTime(`${COOKIE_SECONDS}s`).sign(await cookieKey());
}

export async function openCookie<T>(purpose: Purpose, cookie: string | undefined): Promise<T | null> {
  if (!cookie) return null;
  return jwtVerify(cookie, await cookieKey(), { audience: purpose, algorithms: ["HS256"] }).then((r) => r.payload as T, () => null);
}

export const cookieOptions = (path: string) => ({ httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path, maxAge: COOKIE_SECONDS });

// ---------------------------------------------------------------- signing in

export const CALLBACK_PATH = "/api/auth/aultrum";
const redirectUri = () => appUrl(`${CALLBACK_PATH}/callback`);

export interface PendingSignIn {
  state: string;
  verifier: string;
  nonce: string;
  next: string | null;
  /** The invite (its hash) being accepted, when they're joining a team. */
  invite: string | null;
}

export function newSignIn(opts: { next?: string | null; invite?: string | null } = {}): { pending: PendingSignIn; url: string } {
  const random = (bytes: number) => randomBytes(bytes).toString("base64url");
  const pending = { state: random(16), verifier: random(32), nonce: random(16), next: opts.next ?? null, invite: opts.invite ?? null };
  const query = new URLSearchParams({
    response_type: "code",
    client_id: CLIENT_ID,
    redirect_uri: redirectUri(),
    scope: "openid profile email",
    state: pending.state,
    nonce: pending.nonce,
    code_challenge: createHash("sha256").update(pending.verifier).digest("base64url"),
    code_challenge_method: "S256",
  });
  return { pending, url: `${issuer()}/authorize?${query}` };
}

export interface AultrumIdentity {
  sub: string;
  /** What they gave Aultrum ID, which doesn't check it's theirs. Never enough by itself to open an account. */
  email: string;
}

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

/** Swaps the code for an ID token and checks it: signature, issuer, audience, expiry and nonce. */
export async function completeSignIn(code: string, pending: PendingSignIn): Promise<AultrumIdentity> {
  const res = await fetch(`${issuer()}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri(),
      code_verifier: pending.verifier,
      client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
      client_assertion: await clientAssertion(CLIENT_ID, `${issuer()}/token`),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const json = (await res.json().catch(() => ({}))) as { id_token?: string; error?: string };
  if (!res.ok || !json.id_token) throw new Error(`Aultrum ID token exchange failed: ${json.error ?? res.status}`);
  jwks ??= createRemoteJWKSet(new URL(`${issuer()}/jwks`));
  const { payload } = await jwtVerify(json.id_token, jwks, { issuer: issuer(), audience: CLIENT_ID, algorithms: ["RS256"] });
  if (payload.nonce !== pending.nonce) throw new Error("Aultrum ID nonce mismatch");
  if (!payload.sub || typeof payload.email !== "string") throw new Error("Aultrum ID token is missing claims");
  return { sub: payload.sub, email: payload.email.toLowerCase() };
}

// ---------------------------------------------------------------- who belongs where

const ROLES = { ADMIN: "Admin", MEMBER: "Member", CARER: "Carer" };

/** Tells Aultrum Workspace this person belongs to this organisation. */
export const reportMembership = (sub: string, org: { id: string; name: string }, role: keyof typeof ROLES) =>
  aultrumApi("PUT", "/memberships", { sub, orgId: org.id, orgName: org.name, role: ROLES[role] });

export const removeMembership = (sub: string, orgId: string) => aultrumApi("DELETE", "/memberships", { sub, orgId });
