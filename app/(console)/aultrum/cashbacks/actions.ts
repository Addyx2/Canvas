"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { recordAudit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { CashbackError, ratePercent, recordPurchase, setCashbackStatus } from "@/lib/peak/cashbacks";
import { isAultrumStaff } from "@/lib/staff";

export interface CashbackFormState {
  ok?: string;
  error?: string;
}

async function requireStaff() {
  const user = await requireUser();
  if (!(await isAultrumStaff(user))) redirect("/dashboard");
  return user;
}

const partnerSchema = z.object({
  name: z.string().trim().min(2, "Name the store").max(80),
  description: z.string().trim().max(200),
  rate: z.coerce.number().gt(0, "Set the cashback rate").max(50, "That rate looks too high"),
  url: z.string().trim().max(400).refine((v) => v === "" || /^https:\/\/\S+$/.test(v), "The link must start with https://"),
});

export async function addPartnerAction(_prev: CashbackFormState, formData: FormData): Promise<CashbackFormState> {
  const user = await requireStaff();
  const parsed = partnerSchema.safeParse(Object.fromEntries(["name", "description", "rate", "url"].map((k) => [k, String(formData.get(k) ?? "")])));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the details" };
  const d = parsed.data;
  const rateBps = Math.round(d.rate * 100);
  await prisma.cashbackPartner.create({ data: { name: d.name, description: d.description, rateBps, url: d.url || null } });
  await recordAudit(user, { action: "cashback.partner", summary: `Added cashback partner ${d.name} at ${ratePercent(rateBps)}` });
  revalidatePath("/aultrum/cashbacks");
  return { ok: `${d.name} gives ${ratePercent(rateBps)} back to every carer on Peak.` };
}

export async function togglePartnerAction(formData: FormData): Promise<void> {
  const user = await requireStaff();
  const partner = await prisma.cashbackPartner.findUnique({ where: { id: String(formData.get("id") ?? "") } });
  if (!partner) return;
  await prisma.cashbackPartner.update({ where: { id: partner.id }, data: { active: !partner.active } });
  await recordAudit(user, { action: "cashback.partner", summary: `${partner.active ? "Paused" : "Resumed"} cashback partner ${partner.name}` });
  revalidatePath("/aultrum/cashbacks");
}

const purchaseSchema = z.object({
  partnerId: z.string().min(1, "Choose the store"),
  member: z.string().regex(/^[^:]+:.+$/, "Choose the carer"),
  spend: z.coerce.number().gt(0, "Enter what they spent").max(100_000),
  purchasedAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Check the date"),
  reference: z.string().trim().min(3, "Add the store's reference").max(80),
});

/** Until the cashback provider is connected, staff record purchases the store reports. */
export async function recordPurchaseAction(_prev: CashbackFormState, formData: FormData): Promise<CashbackFormState> {
  const user = await requireStaff();
  const parsed = purchaseSchema.safeParse(Object.fromEntries(["partnerId", "member", "spend", "purchasedAt", "reference"].map((k) => [k, String(formData.get(k) ?? "")])));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the details" };
  const d = parsed.data;
  const [installationId, personId] = [d.member.slice(0, d.member.indexOf(":")), d.member.slice(d.member.indexOf(":") + 1)];
  try {
    const { earning, duplicate } = await recordPurchase({ partnerId: d.partnerId, installationId, personId, spendPence: Math.round(d.spend * 100), purchasedAt: new Date(`${d.purchasedAt}T12:00:00Z`), reference: d.reference });
    if (duplicate) return { error: "That reference is already recorded, so it wasn't counted again." };
    await recordAudit(user, { action: "cashback.purchase", summary: `Recorded a cashback purchase (${d.reference})` });
    revalidatePath("/aultrum/cashbacks");
    return { ok: `Recorded: £${(earning.cashbackPence / 100).toFixed(2)} cashback on its way.` };
  } catch (error) {
    if (error instanceof CashbackError) return { error: error.message };
    throw error;
  }
}

export async function setStatusAction(formData: FormData): Promise<void> {
  const user = await requireStaff();
  const to = z.enum(["CONFIRMED", "PAID", "REVERSED"]).safeParse(formData.get("to"));
  const id = String(formData.get("id") ?? "");
  if (!to.success) return;
  try {
    await setCashbackStatus(id, to.data);
  } catch (error) {
    if (error instanceof CashbackError) return;
    throw error;
  }
  await recordAudit(user, { action: "cashback.status", summary: `Marked a cashback purchase ${to.data.toLowerCase()}` });
  revalidatePath("/aultrum/cashbacks");
}
