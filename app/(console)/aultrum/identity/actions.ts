"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { recordAudit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isAultrumStaff } from "@/lib/staff";

/** Aultrum staff decide which systems may send Aultrum IDs that link a carer's Chorals (D48). */
export async function toggleSharesAultrumIdAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (!(await isAultrumStaff(user))) redirect("/dashboard");
  const platform = await prisma.platform.findUnique({ where: { id: String(formData.get("id") ?? "") } });
  if (!platform) return;
  await prisma.platform.update({ where: { id: platform.id }, data: { sharesAultrumId: !platform.sharesAultrumId } });
  await recordAudit(user, { action: "platform.aultrum_id", summary: `${platform.sharesAultrumId ? "Stopped trusting" : "Trusted"} ${platform.name} to send Aultrum IDs for Peak` });
  revalidatePath("/aultrum/identity");
}
