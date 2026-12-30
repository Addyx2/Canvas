"use server";

import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { recordAudit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { parseAlertEmails } from "@/lib/gateway/alerts";
import { normalisePhone } from "@/lib/gateway/directory";
import { gatewaySettingsSchema, readGatewaySettings, twilioCredentials } from "@/lib/gateway/settings";
import { allowanceCheckout } from "@/lib/allowance";
import { provisionGatewayNumber } from "@/lib/gateway/number";
import { connectNumber } from "@/lib/gateway/twilio";
import { GEM_CATEGORIES } from "@/lib/peak/gems";
import { peakSettingsSchema } from "@/lib/peak/settings";
import { seal } from "@/lib/seal";
import { appUrl } from "@/lib/utils";

export interface FormState {
  ok?: boolean;
  error?: string;
  /** Saved, with something to report (e.g. the Twilio number was connected, or couldn't be). */
  note?: string;
  noteOk?: boolean;
}

async function ownedInstallation(organizationId: string, id: string, moduleKey: string) {
  return prisma.installation.findFirst({ where: { id, organizationId, moduleKey } });
}

function merged(settings: unknown, key: string, value: unknown): Prisma.InputJsonValue {
  const base = settings && typeof settings === "object" ? (settings as Record<string, unknown>) : {};
  return { ...base, [key]: value } as Prisma.InputJsonValue;
}

export async function saveGatewaySettingsAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireAdmin();
  const installation = await ownedInstallation(user.organizationId, String(formData.get("id") ?? ""), "gateway");
  if (!installation) return { error: "Installation not found" };
  const current = readGatewaySettings(installation.settings);

  const onCallRaw = String(formData.get("onCallPhone") ?? "").trim();
  const onCall = onCallRaw ? normalisePhone(onCallRaw) : "";
  if (onCall === null) return { error: "Enter the on-call number in full, e.g. 07700 900123 or +447700900123." };
  const numberRaw = String(formData.get("phoneNumber") ?? "").trim();
  const phoneNumber = numberRaw ? normalisePhone(numberRaw) : "";
  if (phoneNumber === null) return { error: "Enter your Twilio number in full, e.g. +441234567890." };
  const accountSid = String(formData.get("accountSid") ?? "").trim();
  if (accountSid && !/^AC[0-9a-f]{32}$/i.test(accountSid)) return { error: "A Twilio Account SID starts with AC and has 34 characters." };
  if (formData.get("calls") !== "gateway" && !onCall && formData.get("calls") !== current.calls) return { error: "Add the office's phone number, so there's somewhere for calls to ring." };
  const newToken = String(formData.get("authToken") ?? "").trim();
  if (newToken && !/^[0-9a-f]{32}$/i.test(newToken)) return { error: "A Twilio auth token has 32 letters and numbers." };

  const alertRaw = String(formData.get("alertEmails") ?? "").trim();
  const alertEmails = parseAlertEmails(alertRaw);
  if (alertRaw && alertEmails.length === 0) return { error: "Enter alert emails separated by commas, e.g. office@example.co.uk, manager@example.co.uk." };

  const parsed = gatewaySettingsSchema.safeParse({
    serviceName: String(formData.get("serviceName") ?? ""),
    alertEmails: alertEmails.join(", "),
    urgentSms: formData.get("urgentSms") === "on",
    about: String(formData.get("about") ?? ""),
    onCallPhone: onCall,
    calls: String(formData.get("calls") ?? current.calls),
    webchat: formData.get("webchat") === "on",
    twilio: {
      accountSid,
      authTokenSealed: newToken ? await seal(newToken) : formData.get("clearToken") === "on" ? "" : current.twilio.authTokenSealed,
      phoneNumber,
    },
    // The number Elements bought stays with the installation whatever else changes.
    number: current.number,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the details" };
  await prisma.installation.update({ where: { id: installation.id }, data: { settings: merged(installation.settings, "gateway", parsed.data) } });
  await recordAudit(user, { action: "gateway.settings", summary: `Updated Gateway settings for ${installation.tenantName}${newToken ? " (new Twilio token)" : ""}` });
  revalidatePath(`/installations/${installation.id}`);
  const creds = await twilioCredentials(parsed.data);
  if (!creds || creds.aultrum) return { ok: true };
  const connected = await connectNumber(creds, { voice: appUrl(`/api/gateway/${installation.id}/voice`), sms: appUrl(`/api/gateway/${installation.id}/sms`) });
  return { ok: true, note: connected.message, noteOk: connected.ok };
}

export async function savePeakSettingsAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireAdmin();
  const installation = await ownedInstallation(user.organizationId, String(formData.get("id") ?? ""), "peak");
  if (!installation) return { error: "Installation not found" };
  const parsed = peakSettingsSchema.safeParse(Object.fromEntries(["shift", "onTime", "graceMinutes", "streakEvery", "streakBonus", "praise", "pointValuePence"].map((k) => [k, formData.get(k)])));
  if (!parsed.success) return { error: `Check ${parsed.error.issues[0]?.path.join(".")}: ${parsed.error.issues[0]?.message}` };
  await prisma.installation.update({ where: { id: installation.id }, data: { settings: merged(installation.settings, "peak", parsed.data) } });
  await recordAudit(user, { action: "peak.settings", summary: `Updated Peak Chorals for ${installation.tenantName}` });
  revalidatePath(`/installations/${installation.id}`);
  return { ok: true };
}

const rewardSchema = z.object({
  name: z.string().trim().min(2, "Name the reward").max(80),
  description: z.string().trim().max(200).default(""),
  kind: z.enum(["CASH_OUT", "PERK"]),
  cost: z.coerce.number().int().min(1, "Set a cost in Chorals").max(1_000_000),
});

export async function addRewardAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireAdmin();
  const installation = await ownedInstallation(user.organizationId, String(formData.get("id") ?? ""), "peak");
  if (!installation) return { error: "Installation not found" };
  const parsed = rewardSchema.safeParse({ name: formData.get("name"), description: formData.get("description") ?? "", kind: formData.get("kind"), cost: formData.get("cost") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the reward" };
  await prisma.peakReward.create({ data: { ...parsed.data, installationId: installation.id } });
  await recordAudit(user, { action: "peak.reward", summary: `Added the Peak reward "${parsed.data.name}" for ${installation.tenantName}` });
  revalidatePath(`/installations/${installation.id}`);
  return { ok: true };
}

const gemSchema = z.object({
  name: z.string().trim().min(2, "Name the Gem").max(80),
  description: z.string().trim().max(200).default(""),
  category: z.enum(Object.keys(GEM_CATEGORIES) as [keyof typeof GEM_CATEGORIES]),
  sponsor: z.string().trim().max(80).optional().transform((v) => v || null),
  /** 0 means it's only issued by a manager, never traded. */
  cost: z.coerce.number().int().min(0).max(10_000_000),
  value: z.union([z.literal(""), z.coerce.number().min(0).max(100_000)]).optional(),
});

/** Peak Gems: bigger treats, traded for Chorals or issued outright. */
export async function addGemAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireAdmin();
  const installation = await ownedInstallation(user.organizationId, String(formData.get("id") ?? ""), "peak");
  if (!installation) return { error: "Installation not found" };
  const parsed = gemSchema.safeParse({
    name: formData.get("name"),
    description: formData.get("description") ?? "",
    category: formData.get("category"),
    sponsor: formData.get("sponsor") ?? "",
    cost: formData.get("cost") || 0,
    value: formData.get("value") ?? "",
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the Gem" };
  const { value, ...gem } = parsed.data;
  await prisma.peakReward.create({
    data: { ...gem, kind: "GEM", valuePence: typeof value === "number" ? Math.round(value * 100) : null, installationId: installation.id },
  });
  await recordAudit(user, { action: "peak.reward", summary: `Added the Peak Gem "${gem.name}" for ${installation.tenantName}` });
  revalidatePath(`/installations/${installation.id}`);
  return { ok: true };
}

export async function toggleRewardAction(formData: FormData): Promise<void> {
  const user = await requireAdmin();
  const reward = await prisma.peakReward.findFirst({
    where: { id: String(formData.get("rewardId") ?? ""), installation: { organizationId: user.organizationId } },
  });
  if (!reward) return;
  await prisma.peakReward.update({ where: { id: reward.id }, data: { active: !reward.active } });
  await recordAudit(user, { action: "peak.reward", summary: `${reward.active ? "Hid" : "Showed"} the Peak reward "${reward.name}"` });
  revalidatePath(`/installations/${reward.installationId}`);
}

/** Buys (or retries buying) the Gateway's own UK number on Aultrum's account. */
export async function getGatewayNumberAction(formData: FormData): Promise<void> {
  const user = await requireAdmin();
  const installation = await ownedInstallation(user.organizationId, String(formData.get("id") ?? ""), "gateway");
  if (!installation) return;
  const r = await provisionGatewayNumber(installation.id);
  if (r.ok) await recordAudit(user, { action: "gateway.number", summary: `Gateway number ${r.number} set up for ${installation.tenantName}` });
  revalidatePath(`/installations/${installation.id}`);
}

/** Buys credits or a plan for the organisation's Allowance, through Stripe. */
export async function allowanceCheckoutAction(formData: FormData): Promise<void> {
  const user = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { id: true, name: true } });
  const pack = String(formData.get("pack") ?? "") || undefined;
  const plan = String(formData.get("plan") ?? "") || undefined;
  const result = await allowanceCheckout(org, { pack, plan }, appUrl(`/installations/${id}`), user.email);
  if ("error" in result) redirect(`/installations/${id}?allowanceError=${encodeURIComponent(result.error)}`);
  await recordAudit(user, { action: "allowance.checkout", summary: plan ? `Opened checkout for the ${plan} plan` : `Opened checkout for credits (${pack})` });
  redirect(result.url);
}
