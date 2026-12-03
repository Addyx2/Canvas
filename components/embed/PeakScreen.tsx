"use client";

import { formatDistanceToNowStrict } from "date-fns";
import { Award, Banknote, Trophy, CalendarHeart, Car, Footprints, Mountain, Fuel, Gem, Palmtree, Zap, Check, Clock, Copy, Download, ExternalLink, FileText, Flame, Gift, GraduationCap, Heart, HeartHandshake, Medal, Moon, ShieldCheck, ShoppingBag, Sparkles, Tag, Users, X, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { CASHBACK_STATUS, ratePercent, type CashbackState } from "@/lib/peak/cashback-rules";
import type { CvView } from "@/lib/peak/cv-rules";
import { gemCategoryLabel, tradeable } from "@/lib/peak/gem-categories";
import { countLabel, GOAL_METRICS, goalWindow, isGoalMetric, ordinal } from "@/lib/peak/passionboard-rules";
import { choral } from "@/lib/peak/words";

import { usePolling, useEmbedApi } from "./useEmbedApi";

type Kind = "SHIFT" | "ON_TIME" | "STREAK" | "PRAISE" | "AWARD" | "RECOGNITION" | "MILESTONE" | "REDEMPTION" | "REVERSAL";
interface Entry { id: string; kind: Kind; points: number; reason: string; byName: string | null; createdAt: string; member?: { name: string }; where?: string | null }
interface Reward { id: string; name: string; description: string; kind: "CASH_OUT" | "PERK" | "GEM"; cost: number; category: string | null; sponsor: string | null; valuePence: number | null }
interface Settings { pointValuePence: number; praise: number; recognition: number; shift: number; onTime: number; streakEvery: number; streakBonus: number }
interface Badge { id: string; badge: string; name: string; note: string; byName: string; points: number; createdAt: string; member?: { name: string } }
interface BadgeType { key: string; name: string; meaning: string }
interface Offer { id: string; partner: string; title: string; description: string; category: string; headline: string; expiresAt: string | null; claimed: boolean; code?: string | null; url?: string | null }

const BADGE_ICON: Record<string, LucideIcon> = {
  above_and_beyond: Sparkles, kindness: HeartHandshake, always_there: Clock, team_player: Users,
  night_hero: Moon, safe_hands: ShieldCheck, learning: GraduationCap, family_praise: Heart,
};
const CATEGORY: Record<string, string> = { training: "Training", wellbeing: "Wellbeing", money: "Money", shopping: "Shopping", other: "Other" };

const GEM_ICON: Record<string, LucideIcon> = { holiday: Palmtree, car_insurance: Car, energy: Zap, fuel: Fuel };
function GemIcon({ category, className = "h-5 w-5" }: { category: string | null; className?: string }) {
  const Icon = (category && GEM_ICON[category]) || Gem;
  return <Icon className={className} aria-hidden />;
}

function BadgeIcon({ badge, className = "h-5 w-5" }: { badge: string; className?: string }) {
  const Icon = BADGE_ICON[badge] ?? Medal;
  return <Icon className={className} aria-hidden="true" />;
}

interface Board {
  id: string; title: string; metric: string; startsAt: string | null; endsAt: string | null;
  top: { name: string; count: number; place: number; me: boolean }[];
  me: { place: number; count: number } | null;
  people: number;
}

interface ManagerData {
  view: "manager"; tenantName: string; settings: Settings; rewards: Reward[];
  members: { id: string; personId: string; name: string }[];
  pending: { id: string; rewardName: string; kind: string; points: number; amountPence: number | null; createdAt: string; member: { name: string } }[];
  recent: Entry[];
  approved: { id: string; rewardName: string; kind: "CASH_OUT" | "PERK" | "GEM"; amountPence: number | null; decidedAt: string; decidedBy: string | null; member: { name: string } }[];
  paidBySystem: boolean;
  badges: Badge[];
  badgeTypes: BadgeType[];
  passionboard: Board[];
  goalMetrics: { key: string; label: string }[];
}
interface MemberData {
  view: "member"; tenantName: string; settings: Settings; rewards: Reward[];
  me: { name: string; balance: number; streak: number; here: number; cashOut: number; elsewhere: number; valuePence: number };
  entries: Entry[];
  redemptions: { id: string; rewardName: string; kind: "CASH_OUT" | "PERK" | "GEM"; points: number; amountPence: number | null; valuePence: number | null; status: "PENDING" | "APPROVED" | "DECLINED"; createdAt: string; decidedBy: string | null; note: string | null }[];
  badges: Badge[];
  offers: Offer[];
  team: { id: string; name: string }[];
  badgeTypes: BadgeType[];
  passionboard: Board[];
  milestones: { list: { id: string; key: string; title: string; points: number; achievedAt: string }[]; shifts: number; nextShifts: number | null; startedAt: string | null };
  cashback: {
    stores: { id: string; name: string; description: string; rateBps: number; url: string | null }[];
    purchases: { id: string; cashbackPence: number; spendPence: number; purchasedAt: string; status: CashbackState; partner: { name: string } }[];
    totals: { coming: number; paid: number };
    /** Null until a cashback provider is connected. */
    card: { provider: string; linked: boolean; last4: string | null } | null;
  };
}

const pounds = (pence: number) => `£${(pence / 100).toFixed(2).replace(/\.00$/, "")}`;
const ago = (iso: string) => formatDistanceToNowStrict(new Date(iso), { addSuffix: true });
const card = "rounded-xl border border-slate-200 bg-white";
const btn = "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition disabled:opacity-50";

function Points({ value }: { value: number }) {
  return <span className={`tabular-nums font-semibold ${value < 0 ? "text-slate-500" : "text-emerald-700"}`}>{value > 0 ? "+" : ""}{value}</span>;
}

function Notice({ message, tone = "red" }: { message: string | null; tone?: "red" | "green" }) {
  if (!message) return null;
  return <p role="status" className={`rounded-lg px-3 py-2 text-sm ${tone === "red" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-800"}`}>{message}</p>;
}

export function PeakScreen({ token }: { token: string }) {
  const api = useEmbedApi(token);
  const { data, error, refresh } = usePolling(() => api<ManagerData | MemberData>("/api/embed/peak"), 20000);
  if (!data) return <p className="p-6 text-sm text-slate-500">{error ?? "Loading Peak…"}</p>;
  return data.view === "manager" ? <Manager data={data} api={api} refresh={refresh} /> : <Member data={data} api={api} refresh={refresh} />;
}

type Api = ReturnType<typeof useEmbedApi>;

function Manager({ data, api, refresh }: { data: ManagerData; api: Api; refresh: () => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; tone: "red" | "green" } | null>(null);
  const [giving, setGiving] = useState<{ memberId: string; kind: "PRAISE" | "AWARD" | "BADGE" | "GEM" } | null>(null);
  const gems = data.rewards.filter((r) => r.kind === "GEM");
  const [gemId, setGemId] = useState(gems[0]?.id ?? "");
  const [badge, setBadge] = useState(data.badgeTypes[0]?.key ?? "");
  const [reason, setReason] = useState("");
  const [points, setPoints] = useState("25");

  async function run(key: string, fn: () => Promise<unknown>, done: string) {
    setBusy(key);
    setMessage(null);
    try {
      await fn();
      setMessage({ text: done, tone: "green" });
      await refresh();
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : "That didn't work", tone: "red" });
    } finally {
      setBusy(null);
    }
  }

  const givingTo = giving ? data.members.find((m) => m.id === giving.memberId) : null;

  return (
    <div className="space-y-5">
      <Notice message={message?.text ?? null} tone={message?.tone} />

      {data.paidBySystem ? null : <CashOuts api={api} version={data.approved.map((r) => r.id).join()} />}

      {data.pending.length > 0 ? (
        <section className={card}>
          <h2 className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 text-sm font-semibold"><Gift className="h-4 w-4 text-brand-600" />Rewards to approve <span className="rounded-full bg-amber-100 px-2 text-xs text-amber-800">{data.pending.length}</span></h2>
          <ul className="divide-y divide-slate-100">
            {data.pending.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900">{r.member.name}: {r.rewardName}</p>
                  <p className="text-xs text-slate-500">{choral(r.points)}{r.amountPence ? ` · pays ${pounds(r.amountPence)} through payroll` : ""} · {ago(r.createdAt)}</p>
                </div>
                <div className="flex gap-2">
                  <button className={`${btn} bg-ink text-white hover:bg-slate-800`} disabled={!!busy} onClick={() => run(r.id, () => api(`/api/embed/peak/redemptions/${r.id}`, { decision: "approve" }), `Approved ${r.rewardName} for ${r.member.name}.`)}>
                    <Check className="h-4 w-4" />Approve
                  </button>
                  <button className={`${btn} border border-slate-300 text-slate-700 hover:bg-slate-50`} disabled={!!busy} onClick={() => run(r.id, () => api(`/api/embed/peak/redemptions/${r.id}`, { decision: "decline" }), `Declined. ${r.member.name}'s Chorals were returned.`)}>
                    <X className="h-4 w-4" />Decline
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <Passionboard boards={data.passionboard} manage={{ api, refresh, metrics: data.goalMetrics }} />

      <div className="grid items-start gap-5 lg:grid-cols-[1.3fr_1fr]">
        <section className={card}>
          <h2 className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 text-sm font-semibold"><Users className="h-4 w-4 text-brand-600" />Your team</h2>
          <p className="px-4 pt-3 text-xs text-slate-500">Recognise anyone here. Peak never ranks people, and their Chorals are theirs: you don&apos;t see balances.</p>
          {data.members.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">Carers appear here as they complete shifts and clock in.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.members.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
                  <p className="min-w-0 truncate text-sm font-medium text-slate-900">{m.name}</p>
                  <div className="flex gap-1.5">
                    <button className={`${btn} border border-slate-200 text-slate-700 hover:bg-slate-50`} onClick={() => { setGiving({ memberId: m.id, kind: "PRAISE" }); setReason(""); }}><Heart className="h-3.5 w-3.5" />Praise</button>
                    <button className={`${btn} border border-slate-200 text-slate-700 hover:bg-slate-50`} onClick={() => { setGiving({ memberId: m.id, kind: "BADGE" }); setReason(""); setPoints("0"); }}><Medal className="h-3.5 w-3.5" />Badge</button>
                    <button className={`${btn} border border-slate-200 text-slate-700 hover:bg-slate-50`} onClick={() => { setGiving({ memberId: m.id, kind: "AWARD" }); setReason(""); setPoints("25"); }}><Award className="h-3.5 w-3.5" />Bonus</button>
                    {gems.length > 0 ? <button className={`${btn} border border-slate-200 text-slate-700 hover:bg-slate-50`} onClick={() => { setGiving({ memberId: m.id, kind: "GEM" }); setReason(""); setGemId(gems[0]!.id); }}><Gem className="h-3.5 w-3.5" />Gem</button> : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="space-y-5">
          {giving && givingTo ? (
            <form
              className={`${card} space-y-3 p-4`}
              onSubmit={(e) => {
                e.preventDefault();
                if (giving.kind === "GEM") {
                  const gem = gems.find((g) => g.id === gemId);
                  void run("give", () => api("/api/embed/peak/gems", { memberId: giving.memberId, rewardId: gemId, note: reason || undefined }), `Gave ${givingTo.name} ${gem?.name ?? "a Gem"}. Arrange it with them.`).then(() => setGiving(null));
                  return;
                }
                if (giving.kind === "BADGE") {
                  const name = data.badgeTypes.find((b) => b.key === badge)?.name ?? "badge";
                  void run("give", () => api("/api/embed/peak/badge", { memberId: giving.memberId, badge, note: reason, points: Number(points) || 0 }), `Gave ${givingTo.name} the ${name} badge${Number(points) > 0 ? ` and ${choral(Number(points))}` : ""}.`).then(() => setGiving(null));
                  return;
                }
                void run("give", () => api("/api/embed/peak/award", { memberId: giving.memberId, kind: giving.kind, reason, points: giving.kind === "AWARD" ? Number(points) : undefined }), giving.kind === "PRAISE" ? `Praise sent to ${givingTo.name} (+${data.settings.praise}).` : `Gave ${givingTo.name} ${choral(Number(points))} as a bonus.`).then(() => setGiving(null));
              }}
            >
              <p className="text-sm font-semibold">{giving.kind === "PRAISE" ? `Praise ${givingTo.name}` : giving.kind === "BADGE" ? `Give ${givingTo.name} a badge` : giving.kind === "GEM" ? `Give ${givingTo.name} a Gem` : `Bonus Chorals for ${givingTo.name}`}</p>
              {giving.kind === "BADGE" ? (
                <fieldset className="grid grid-cols-2 gap-2">
                  <legend className="sr-only">Badge</legend>
                  {data.badgeTypes.map((b) => (
                    <label key={b.key} className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2 text-xs ${badge === b.key ? "border-brand-500 bg-brand-50" : "border-slate-200 hover:bg-slate-50"}`}>
                      <input type="radio" name="badge" value={b.key} checked={badge === b.key} onChange={() => setBadge(b.key)} className="sr-only" />
                      <BadgeIcon badge={b.key} className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
                      <span><span className="block font-semibold text-slate-800">{b.name}</span><span className="text-slate-500">{b.meaning}</span></span>
                    </label>
                  ))}
                </fieldset>
              ) : null}
              {giving.kind === "GEM" ? (
                <fieldset className="grid gap-2">
                  <legend className="sr-only">Gem</legend>
                  {gems.map((g) => (
                    <label key={g.id} className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2 text-xs ${gemId === g.id ? "border-brand-500 bg-brand-50" : "border-slate-200 hover:bg-slate-50"}`}>
                      <input type="radio" name="gem" value={g.id} checked={gemId === g.id} onChange={() => setGemId(g.id)} className="sr-only" />
                      <GemIcon category={g.category} className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
                      <span><span className="block font-semibold text-slate-800">{g.name}</span><span className="text-slate-500">{[gemCategoryLabel(g.category), g.valuePence ? `about ${pounds(g.valuePence)}` : null, g.sponsor ? `from ${g.sponsor}` : null].filter(Boolean).join(" · ")}</span></span>
                    </label>
                  ))}
                </fieldset>
              ) : null}
              <label className="block text-xs font-medium text-slate-600">{giving.kind === "AWARD" ? "What's it for?" : giving.kind === "GEM" ? "A note for them (optional)" : "What did they do well?"}
                <input value={reason} onChange={(e) => setReason(e.target.value)} required={giving.kind !== "GEM"} minLength={giving.kind === "GEM" ? 0 : 2} maxLength={200} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500" />
              </label>
              {giving.kind === "GEM" ? <p className="text-xs text-slate-500">Given outright: no Chorals are spent. Arrange the Gem with them.</p> : giving.kind === "PRAISE" ? <p className="text-xs text-slate-500">Praise gives {choral(data.settings.praise)}.</p> : (
                <label className="block text-xs font-medium text-slate-600">{giving.kind === "BADGE" ? "Bonus Chorals (optional)" : "Chorals"}
                  <input type="number" min={giving.kind === "BADGE" ? 0 : 1} max={1000} value={points} onChange={(e) => setPoints(e.target.value)} className="mt-1 w-28 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500" />
                </label>
              )}
              <div className="flex gap-2">
                <button type="submit" disabled={busy === "give"} className={`${btn} bg-ink text-white hover:bg-slate-800`}>Give</button>
                <button type="button" onClick={() => setGiving(null)} className={`${btn} text-slate-600 hover:bg-slate-50`}>Cancel</button>
              </div>
            </form>
          ) : null}

          {data.badges.length > 0 ? (
            <section className={card}>
              <h2 className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 text-sm font-semibold"><Medal className="h-4 w-4 text-brand-600" />Recent recognition</h2>
              <ul className="divide-y divide-slate-100">
                {data.badges.map((b) => (
                  <li key={b.id} className="flex items-start gap-3 px-4 py-2.5 text-sm">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700"><BadgeIcon badge={b.badge} className="h-4 w-4" /></span>
                    <div className="min-w-0"><p className="text-slate-800"><span className="font-medium">{b.member?.name}</span>: {b.name}</p><p className="truncate text-xs text-slate-500">“{b.note}” · {b.byName} · {ago(b.createdAt)}</p></div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className={card}>
            <h2 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold">Recent Chorals</h2>
            {data.recent.length === 0 ? <p className="p-6 text-sm text-slate-500">Nothing yet.</p> : (
              <ul className="divide-y divide-slate-100">
                {data.recent.map((e) => (
                  <li key={e.id} className="flex items-start justify-between gap-3 px-4 py-2.5 text-sm">
                    <div className="min-w-0"><p className="truncate text-slate-800">{e.member?.name}</p><p className="truncate text-xs text-slate-500">{e.reason} · {ago(e.createdAt)}</p></div>
                    <Points value={e.points} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          {data.approved.length > 0 ? (
            <section className={card}>
              <h2 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold">Recently approved</h2>
              <p className="px-4 pt-3 text-xs text-slate-500">{data.paidBySystem ? "Cash-outs were sent to your system to pay through payroll." : "Cash-outs appear under Cash-outs to pay. Give perks and Gems by hand."}</p>
              <ul className="divide-y divide-slate-100">
                {data.approved.map((r) => (
                  <li key={r.id} className="flex items-start justify-between gap-3 px-4 py-2.5 text-sm">
                    <div className="min-w-0"><p className="truncate text-slate-800">{r.member.name}: {r.rewardName}</p><p className="text-xs text-slate-500">Approved {ago(r.decidedAt)}{r.decidedBy ? ` by ${r.decidedBy}` : ""}</p></div>
                    {r.amountPence ? <span className="tabular-nums font-semibold text-slate-800">{pounds(r.amountPence)}</span> : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className={`${card} p-4 text-xs leading-relaxed text-slate-500`}>
            <p className="font-semibold text-slate-700">How Chorals are earned</p>
            <p className="mt-1">{data.settings.shift} per completed shift, {data.settings.onTime} for clocking in on time{data.settings.streakEvery > 0 ? `, ${data.settings.streakBonus} bonus every ${data.settings.streakEvery} on time in a row` : ""}, {data.settings.praise} for praise. 100 Chorals cash out at {pounds(100 * data.settings.pointValuePence)}.</p>
          </section>
        </div>
      </div>
    </div>
  );
}

function Member({ data, api, refresh }: { data: MemberData; api: Api; refresh: () => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; tone: "red" | "green" } | null>(null);
  const status = { PENDING: "Waiting for approval", APPROVED: "Approved", DECLINED: "Declined" } as const;

  async function redeem(reward: Reward) {
    setBusy(reward.id);
    setMessage(null);
    try {
      await api("/api/embed/peak/redeem", { rewardId: reward.id });
      setMessage({ text: `Requested ${reward.name}. Your manager will approve it.`, tone: "green" });
      await refresh();
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : "That didn't work", tone: "red" });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-5">
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-950 via-slate-900 to-brand-900 p-5 text-white shadow-lg">
        <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-brand-500/20 blur-2xl" />
        <p className="font-mono text-[11px] uppercase tracking-wider text-white/50">Peak · {data.tenantName}</p>
        <p className="mt-3 font-mono text-4xl font-bold tabular-nums">{choral(data.me.balance)}</p>
        <p className="mt-1 font-mono text-sm text-white/70">{pounds(data.me.valuePence)} can be cashed out here</p>
        <p className="mt-1 text-xs text-white/60">Your Chorals never expire and move with you.{data.me.elsewhere > 0 ? ` ${choral(data.me.elsewhere)} came from other employers: use them on perks and Gems.` : ""}</p>
        <a href="#rewards" className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-white/90"><Gift className="h-4 w-4" />Use your Chorals</a>
      </section>
      <section className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700"><Flame className="h-5 w-5" /></span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-amber-950">{data.me.streak > 0 ? `${data.me.streak} on-time clock-in${data.me.streak === 1 ? "" : "s"} in a row` : "Start an on-time streak"}</p>
          <p className="text-xs text-amber-800">
            {data.settings.streakEvery > 0
              ? `Every ${data.settings.streakEvery} in a row earns a ${data.settings.streakBonus}-Choral bonus${data.me.streak > 0 ? `. ${data.settings.streakEvery - (data.me.streak % data.settings.streakEvery)} to go.` : "."}`
              : `Clocking in on time earns ${choral(data.settings.onTime)}.`}
          </p>
        </div>
      </section>
      <Notice message={message?.text ?? null} tone={message?.tone} />

      <section id="rewards" className={`${card} scroll-mt-4`}>
        <h2 className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 text-sm font-semibold"><Gift className="h-4 w-4 text-brand-600" />Rewards</h2>
        <ul className="divide-y divide-slate-100">
          {data.rewards.filter((r) => r.kind !== "GEM").map((r) => {
            const short = r.cost - (r.kind === "CASH_OUT" ? data.me.cashOut : data.me.balance);
            return (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0"><p className="text-sm font-medium text-slate-900">{r.name}</p><p className="text-xs text-slate-500">{choral(r.cost)}{r.description ? ` · ${r.description}` : ""}</p></div>
                <button className={`${btn} ${short <= 0 ? "bg-ink text-white hover:bg-slate-800" : "border border-slate-200 text-slate-400"}`} disabled={short > 0 || !!busy} onClick={() => redeem(r)}>
                  {short <= 0 ? "Redeem" : r.kind === "CASH_OUT" && data.me.balance >= r.cost ? "Earned elsewhere" : `${short.toLocaleString("en-GB")} to go`}
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <Passionboard boards={data.passionboard} />

      <Milestones milestones={data.milestones} />

      <Gems data={data} busy={busy} redeem={redeem} />

      <BadgeShelf badges={data.badges} />

      <Recognise data={data} api={api} refresh={refresh} />

      <Cashbacks cashback={data.cashback} api={api} />

      <PeakCv api={api} />

      <Offers offers={data.offers} api={api} refresh={refresh} />

      {data.redemptions.length > 0 ? (
        <section className={card}>
          <h2 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold">Your requests</h2>
          <ul className="divide-y divide-slate-100">
            {data.redemptions.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span className="min-w-0 truncate">{r.rewardName}<span className="text-xs text-slate-500"> · {ago(r.createdAt)}</span></span>
                <span className={`text-xs font-semibold ${r.status === "APPROVED" ? "text-emerald-700" : r.status === "DECLINED" ? "text-slate-500" : "text-amber-700"}`}>{status[r.status]}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className={card}>
        <h2 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold">Latest activity</h2>
        {data.entries.length === 0 ? <p className="p-6 text-sm text-slate-500">Complete shifts and clock in on time to start earning.</p> : (
          <ul className="divide-y divide-slate-100">
            {data.entries.map((e) => (
              <li key={e.id} className="flex items-start justify-between gap-3 px-4 py-2.5 text-sm">
                <div className="min-w-0"><p className="text-slate-800">{e.reason}</p><p className="text-xs text-slate-500">{ago(e.createdAt)}{e.where ? ` · ${e.where}` : ""}</p></div>
                <Points value={e.points} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** Passionboard: a leaderboard set by a goal. Progress towards the goal only, never Chorals. */
function Passionboard({ boards, manage }: { boards: Board[]; manage?: { api: Api; refresh: () => Promise<void>; metrics: { key: string; label: string }[] } }) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [metric, setMetric] = useState("pickups");
  const [timed, setTimed] = useState(false);
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!manage && boards.length === 0) return null;

  async function act(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await manage!.refresh();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work");
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={card}>
      <h2 className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 text-sm font-semibold">
        <span className="flex items-center gap-2"><Trophy className="h-4 w-4 text-brand-600" />Passionboard</span>
        {manage && !adding ? <button className={`${btn} border border-slate-200 text-slate-700 hover:bg-slate-50`} onClick={() => { setAdding(true); setTitle(""); }}>Set a goal</button> : null}
      </h2>
      {manage ? <p className="px-4 pt-3 text-xs text-slate-500">Set a goal and the board ranks progress towards it. It never shows anyone&apos;s Chorals, and only people who&apos;ve made a start are listed.</p> : null}
      {manage && adding ? (
        <form
          className="m-4 space-y-3 rounded-xl border border-slate-200 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void act(() => manage.api("/api/embed/peak/goals", { title, metric, startsOn: timed ? startsOn : "", endsOn: timed ? endsOn : "" })).then((ok) => ok && setAdding(false));
          }}
        >
          <label className="block text-xs font-medium text-slate-600">Goal
            <input value={title} onChange={(e) => setTitle(e.target.value)} required minLength={2} maxLength={80} placeholder="Who covers the most open shifts this month?" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500" />
          </label>
          <label className="block text-xs font-medium text-slate-600">Counts
            <select value={metric} onChange={(e) => setMetric(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
              {manage.metrics.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
            </select>
          </label>
          <fieldset className="flex gap-4 text-xs text-slate-700">
            <legend className="sr-only">When</legend>
            <label className="flex items-center gap-1.5"><input type="radio" checked={!timed} onChange={() => setTimed(false)} />All time</label>
            <label className="flex items-center gap-1.5"><input type="radio" checked={timed} onChange={() => setTimed(true)} />Between dates</label>
          </fieldset>
          {timed ? (
            <div className="flex flex-wrap gap-3">
              <label className="text-xs font-medium text-slate-600">From<input type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} required className="mt-1 block rounded-lg border border-slate-300 px-3 py-1.5 text-sm" /></label>
              <label className="text-xs font-medium text-slate-600">To<input type="date" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} required className="mt-1 block rounded-lg border border-slate-300 px-3 py-1.5 text-sm" /></label>
            </div>
          ) : null}
          {metric === "pickups" ? <p className="text-xs text-slate-500">A picked-up shift counts once it&apos;s completed.</p> : null}
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className={`${btn} bg-ink text-white hover:bg-slate-800`}>Set goal</button>
            <button type="button" onClick={() => setAdding(false)} className={`${btn} text-slate-600 hover:bg-slate-50`}>Cancel</button>
          </div>
        </form>
      ) : null}
      <Notice message={error} />
      {boards.length === 0 ? (
        <p className="p-6 text-sm text-slate-500">No goals yet. Set one, such as the most open shifts picked up this month.</p>
      ) : (
        <div className="grid gap-4 p-4 md:grid-cols-2">
          {boards.map((b) => (
            <div key={b.id} className="rounded-xl border border-slate-200">
              <div className="flex items-start justify-between gap-2 border-b border-slate-100 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">{b.title}</p>
                  <p className="text-xs text-slate-500">{isGoalMetric(b.metric) ? GOAL_METRICS[b.metric].label : b.metric} · {goalWindow(b)}</p>
                </div>
                {manage ? <button className="shrink-0 text-xs font-medium text-slate-500 hover:text-red-700" disabled={busy} onClick={() => void act(() => manage.api(`/api/embed/peak/goals/${b.id}`, {}))}>End</button> : null}
              </div>
              {b.top.length === 0 ? (
                <p className="px-3 py-4 text-xs text-slate-500">Nobody yet. The first to make a start leads.</p>
              ) : (
                <ol className="divide-y divide-slate-100">
                  {b.top.map((s) => (
                    <li key={`${s.place}-${s.name}`} className={`flex items-center justify-between gap-3 px-3 py-2 text-sm ${s.me ? "bg-brand-50" : ""}`}>
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${s.place === 1 ? "bg-amber-100 text-amber-800" : s.place === 2 ? "bg-slate-200 text-slate-700" : s.place === 3 ? "bg-orange-100 text-orange-800" : "bg-slate-50 text-slate-500"}`}>{s.place}</span>
                        <span className="truncate font-medium text-slate-900">{s.name}{s.me ? <span className="ml-1 text-xs font-normal text-brand-700">(you)</span> : null}</span>
                      </span>
                      <span className="shrink-0 text-xs tabular-nums text-slate-600">{countLabel(b.metric, s.count)}</span>
                    </li>
                  ))}
                </ol>
              )}
              {b.me ? <p className="border-t border-slate-100 bg-brand-50 px-3 py-2 text-xs text-brand-800">You&apos;re {ordinal(b.me.place)} with {countLabel(b.metric, b.me.count)}.</p> : null}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

const MILESTONE_ICON: Record<string, LucideIcon> = { shifts: Footprints, streak: Flame, praise: Heart, recognition: HeartHandshake, years: CalendarHeart, check: GraduationCap };

/** Peak Milestones: moments in their working life, each kept once. */
function Milestones({ milestones }: { milestones: MemberData["milestones"] }) {
  const { list, shifts, nextShifts } = milestones;
  const toGo = nextShifts ? nextShifts - shifts : null;
  return (
    <section className={card}>
      <h2 className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 text-sm font-semibold"><Mountain className="h-4 w-4 text-brand-600" />Milestones{list.length > 0 ? <span className="rounded-full bg-brand-50 px-2 text-xs text-brand-700">{list.length}</span> : null}</h2>
      {toGo ? (
        <div className="border-b border-slate-100 px-4 py-3">
          <div className="flex items-baseline justify-between text-xs"><span className="font-medium text-slate-700">Next: your {nextShifts!.toLocaleString("en-GB")}{nextShifts === 1 ? "st" : "th"} visit</span><span className="text-slate-500">{toGo.toLocaleString("en-GB")} to go</span></div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.min(100, Math.round((shifts / nextShifts!) * 100))}%` }} /></div>
        </div>
      ) : null}
      {list.length === 0 ? (
        <p className="p-6 text-sm text-slate-500">Your first visit, on-time streaks, courses completed and years with the team appear here.</p>
      ) : (
        <ol className="space-y-0 p-4">
          {list.map((m, i) => {
            const Icon = MILESTONE_ICON[m.key.split(":")[0]!] ?? Mountain;
            return (
              <li key={m.id} className="relative flex gap-3 pb-4 last:pb-0">
                {i < list.length - 1 ? <span className="absolute left-4 top-8 h-[calc(100%-2rem)] w-px bg-slate-200" aria-hidden /> : null}
                <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700"><Icon className="h-4 w-4" aria-hidden /></span>
                <div className="min-w-0 pt-1"><p className="text-sm font-medium text-slate-900">{m.title}{m.points > 0 ? <span className="ml-1.5 text-xs font-medium text-emerald-700">+{m.points}</span> : null}</p><p className="text-xs text-slate-500">{ago(m.achievedAt)}</p></div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

/** Peak Cashbacks: a flat rate back at partner stores, with nothing to claim. */
function Cashbacks({ cashback, api }: { cashback: MemberData["cashback"]; api: ReturnType<typeof useEmbedApi> }) {
  const [linking, setLinking] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  if (cashback.stores.length === 0 && cashback.purchases.length === 0) return null;
  const linkCard = async () => {
    // Open the tab first so the browser doesn't block it, then point it at the provider.
    const tab = window.open("", "_blank");
    setLinking(true);
    setLinkError(null);
    try {
      const { url } = await api<{ url: string }>("/api/embed/peak/cashback/link", {});
      if (tab) tab.location.href = url;
      else window.location.href = url;
    } catch (e) {
      tab?.close();
      setLinkError(e instanceof Error ? e.message : "Couldn't open card linking");
    } finally {
      setLinking(false);
    }
  };
  return (
    <section className={card}>
      <h2 className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 text-sm font-semibold"><ShoppingBag className="h-4 w-4 text-brand-600" />Cashbacks</h2>
      <div className="grid grid-cols-2 gap-3 border-b border-slate-100 p-4">
        <div><p className="font-mono text-2xl font-bold tabular-nums text-slate-900">{pounds(cashback.totals.coming)}</p><p className="text-xs text-slate-500">on its way</p></div>
        <div><p className="font-mono text-2xl font-bold tabular-nums text-emerald-700">{pounds(cashback.totals.paid)}</p><p className="text-xs text-slate-500">paid to you</p></div>
        <p className="col-span-2 text-xs text-slate-500">Shop as usual at these stores and money comes back to you, with nothing to claim. It comes from the store, not your employer, and only you see it.</p>
      </div>
      {cashback.card ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
          {cashback.card.linked ? (
            <p className="flex items-center gap-1.5 text-sm text-slate-800"><Check className="h-4 w-4 text-emerald-600" />{cashback.card.last4 ? `Card ending ${cashback.card.last4} linked` : "Your card is linked"}</p>
          ) : (
            <p className="text-sm text-slate-700">Link the card you shop with and cashback is tracked for you.</p>
          )}
          <button type="button" className={`${btn} ${cashback.card.linked ? "border border-slate-300 text-slate-700 hover:bg-slate-50" : "bg-ink text-white hover:bg-slate-800"}`} disabled={linking} onClick={() => void linkCard()}>
            {linking ? "Opening…" : cashback.card.linked ? "Change card" : "Link a card"}<ExternalLink className="h-3.5 w-3.5" />
          </button>
          <p className="w-full text-xs text-slate-500">You link it on {cashback.card.provider}&apos;s own page. Your card details go to them, never to Peak or your employer.</p>
          {linkError ? <p role="alert" className="w-full text-xs text-red-700">{linkError}</p> : null}
        </div>
      ) : (
        <p className="border-b border-slate-100 px-4 py-3 text-xs text-slate-500">Prototype: card linking isn&apos;t open yet, so purchases are added when a store reports them.</p>
      )}
      {cashback.stores.length > 0 ? (
        <ul className="divide-y divide-slate-100">
          {cashback.stores.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
              <div className="min-w-0"><p className="text-sm font-medium text-slate-900">{s.name}</p>{s.description ? <p className="truncate text-xs text-slate-500">{s.description}</p> : null}</div>
              <div className="flex shrink-0 items-center gap-3">
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">{ratePercent(s.rateBps)} back</span>
                {s.url ? <a href={s.url} target="_blank" rel="noreferrer" className="text-slate-400 hover:text-slate-700" aria-label={`Open ${s.name}`}><ExternalLink className="h-4 w-4" /></a> : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {cashback.purchases.length > 0 ? (
        <>
          <h3 className="border-t border-slate-100 px-4 pt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Your purchases</h3>
          <ul className="divide-y divide-slate-100">
            {cashback.purchases.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <div className="min-w-0"><p className="text-slate-800">{p.partner.name}<span className="text-xs text-slate-500"> · spent {pounds(p.spendPence)} · {ago(p.purchasedAt)}</span></p><p className="text-xs text-slate-500">{CASHBACK_STATUS[p.status]}</p></div>
                <span className={`tabular-nums font-semibold ${p.status === "REVERSED" ? "text-slate-400 line-through" : "text-emerald-700"}`}>{pounds(p.cashbackPence)}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

interface CvState { headline: string; hidden: string[]; shared: boolean; shareUrl: string | null; sections: readonly { key: string; label: string }[]; view: CvView }

/** The Peak CV (D51): built from the carer's verified work. Theirs to share, download or delete. */
function PeakCv({ api }: { api: Api }) {
  const [cv, setCv] = useState<CvState | null>(null);
  const [open, setOpen] = useState(false);
  const [headline, setHeadline] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const load = useCallback(async () => {
    const next = await api<CvState>("/api/embed/peak/cv");
    setCv(next);
    setHeadline(next.headline);
  }, [api]);
  useEffect(() => { void load().catch(() => undefined); }, [load]);
  if (!cv) return null;

  const act = async (body: Record<string, unknown>, done?: string) => {
    setBusy(true);
    setNote(null);
    try {
      const next = await api<CvState>("/api/embed/peak/cv", body);
      setCv(next);
      setHeadline(next.headline);
      if (done) setNote(done);
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };
  const toggle = (key: string) => void act({ action: "save", headline, hidden: cv.hidden.includes(key) ? cv.hidden.filter((k) => k !== key) : [...cv.hidden, key] });
  const openCv = async () => {
    const tab = window.open("", "_blank");
    try {
      const { url } = await api<{ url: string }>("/api/embed/peak/cv", { action: "open" });
      if (tab) tab.location.href = url;
      else window.location.href = url;
    } catch (e) {
      tab?.close();
      setNote(e instanceof Error ? e.message : "Couldn't open your CV");
    }
  };
  const v = cv.view;
  const facts = [v.timeInCare ? `${v.timeInCare} in care` : null, v.visits ? `${v.visits.completed.toLocaleString("en-GB")} visits` : null, v.training?.length ? `${v.training.length} checks and courses` : null].filter(Boolean);

  return (
    <section className={card}>
      <h2 className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 text-sm font-semibold"><FileText className="h-4 w-4 text-brand-600" />Peak CV</h2>
      <div className="space-y-3 p-4">
        <p className="text-sm text-slate-700">Your CV, built from your verified work{facts.length ? `: ${facts.join(" · ")}` : ""}. It&apos;s yours: only you choose what&apos;s on it and who sees it. Your employer can&apos;t see or change it.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={`${btn} bg-ink text-white hover:bg-slate-800`} disabled={busy} onClick={() => void openCv()}><Download className="h-3.5 w-3.5" />View and download</button>
          <button type="button" className={`${btn} border border-slate-300 text-slate-700 hover:bg-slate-50`} onClick={() => setOpen((o) => !o)}>{open ? "Done" : "Edit"}</button>
          <button type="button" className={`${btn} border border-slate-300 text-slate-700 hover:bg-slate-50`} disabled={busy} onClick={() => void act({ action: "share", on: !cv.shared }, cv.shared ? "Sharing is off. The old link no longer opens your CV." : "Anyone with the link can now see your CV.")}>
            {cv.shared ? "Stop sharing" : "Share a link"}
          </button>
        </div>
        {cv.shared && cv.shareUrl ? (
          <button type="button" className={`${btn} w-full justify-between border border-dashed border-slate-300 font-mono text-xs text-slate-700 hover:bg-slate-50`} onClick={() => { void navigator.clipboard?.writeText(cv.shareUrl ?? ""); setCopied(true); }}>
            <span className="truncate">{cv.shareUrl}</span><span className="flex shrink-0 items-center gap-1 font-sans">{copied ? "Copied" : "Copy"}<Copy className="h-3.5 w-3.5" /></span>
          </button>
        ) : null}
        {open ? (
          <div className="space-y-3 rounded-xl border border-slate-200 p-3">
            <label className="block text-sm font-medium text-slate-800">A line about you
              <textarea value={headline} onChange={(e) => setHeadline(e.target.value)} maxLength={280} rows={2} placeholder="e.g. Calm, reliable carer who loves night shifts" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal" />
            </label>
            <button type="button" className={`${btn} bg-ink text-white hover:bg-slate-800`} disabled={busy || headline === cv.headline} onClick={() => void act({ action: "save", headline, hidden: cv.hidden }, "Saved.")}>Save</button>
            <fieldset>
              <legend className="text-sm font-medium text-slate-800">Show on my CV</legend>
              <div className="mt-1 grid gap-1 sm:grid-cols-2">
                {cv.sections.map((sec) => (
                  <label key={sec.key} className="flex items-center gap-2 text-sm text-slate-700">
                    <input type="checkbox" checked={!cv.hidden.includes(sec.key)} disabled={busy} onChange={() => toggle(sec.key)} />{sec.label}
                  </label>
                ))}
              </div>
            </fieldset>
            <button type="button" className="text-xs font-medium text-red-700 hover:text-red-800" disabled={busy} onClick={() => { if (window.confirm("Delete your Peak CV? Your choices are forgotten and any link you shared stops working. Your work records stay with your employers.")) void act({ action: "delete" }, "Deleted. Links you shared no longer work."); }}>
              Delete my CV
            </button>
          </div>
        ) : null}
        {note ? <p role="status" className="text-xs text-slate-600">{note}</p> : null}
        <p className="text-xs text-slate-500">It shows work done, never anything about the people you care for or what co-workers wrote.</p>
      </div>
    </section>
  );
}

/** Peak Gems: bigger treats, traded for Chorals or given outright by a manager. */
function Gems({ data, busy, redeem }: { data: MemberData; busy: string | null; redeem: (r: Reward) => Promise<void> }) {
  const gems = data.rewards.filter((r) => r.kind === "GEM");
  const mine = data.redemptions.filter((r) => r.kind === "GEM" && r.status === "APPROVED");
  if (gems.length === 0 && mine.length === 0) return null;
  return (
    <section className={card}>
      <h2 className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 text-sm font-semibold"><Gem className="h-4 w-4 text-brand-600" />Peak Gems</h2>
      {mine.length > 0 ? (
        <ul className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-2">
          {mine.map((g) => (
            <li key={g.id} className="rounded-xl bg-gradient-to-br from-brand-600 to-brand-800 p-3 text-white">
              <p className="text-sm font-semibold">{g.rewardName}</p>
              <p className="text-xs text-white/80">{g.points > 0 ? `Traded for ${choral(g.points)}` : `From ${g.decidedBy ?? data.tenantName}`} · {ago(g.createdAt)}</p>
              {g.note ? <p className="mt-1 text-xs text-white/90">“{g.note}”</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
      <ul className="divide-y divide-slate-100">
        {gems.map((g) => {
          const short = g.cost - data.me.balance;
          return (
            <li key={g.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="flex min-w-0 gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><GemIcon category={g.category} className="h-4 w-4" /></span>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900">{g.name}</p>
                  <p className="text-xs text-slate-500">{[gemCategoryLabel(g.category), g.sponsor ? `sponsored by ${g.sponsor}` : null, g.description || null].filter(Boolean).join(" · ")}</p>
                  <p className="text-xs text-slate-500">{tradeable(g) ? choral(g.cost) : `Given by ${data.tenantName}`}</p>
                </div>
              </div>
              {tradeable(g) ? (
                <button className={`${btn} ${short <= 0 ? "bg-ink text-white hover:bg-slate-800" : "border border-slate-200 text-slate-400"}`} disabled={short > 0 || !!busy} onClick={() => redeem(g)}>
                  {short > 0 ? `${short.toLocaleString("en-GB")} to go` : "Trade"}
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Co-worker Recognition: recognise anyone in the organisation, as often as you like. */
function Recognise({ data, api, refresh }: { data: MemberData; api: Api; refresh: () => Promise<void> }) {
  const [memberId, setMemberId] = useState("");
  const [badge, setBadge] = useState(data.badgeTypes.find((b) => b.key === "team_player")?.key ?? data.badgeTypes[0]?.key ?? "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: "red" | "green" } | null>(null);
  const to = data.team.find((m) => m.id === memberId);

  async function send() {
    if (!to) return;
    setBusy(true);
    setMessage(null);
    try {
      await api("/api/embed/peak/recognise", { memberId, badge, note });
      setMessage({ text: `Recognised ${to.name}${data.settings.recognition > 0 ? `. They earn ${choral(data.settings.recognition)}.` : "."}`, tone: "green" });
      setMemberId("");
      setNote("");
      await refresh();
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : "That didn't work", tone: "red" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={card}>
      <h2 className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 text-sm font-semibold"><HeartHandshake className="h-4 w-4 text-brand-600" />Recognise a co-worker</h2>
      {data.team.length === 0 ? (
        <p className="p-6 text-sm text-slate-500">When your co-workers join Peak, you can recognise their work here.</p>
      ) : (
        <div className="space-y-3 p-4">
          <p className="text-xs text-slate-500">Anyone in {data.tenantName}, as often as you like.{data.settings.recognition > 0 ? ` Each recognition earns them ${choral(data.settings.recognition)}.` : ""}</p>
          <label className="block text-xs font-medium text-slate-600">
            Who
            <select value={memberId} onChange={(e) => setMemberId(e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900">
              <option value="">Choose a co-worker</option>
              {data.team.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </label>
          <fieldset className="grid gap-2 sm:grid-cols-2">
            <legend className="mb-1 text-xs font-medium text-slate-600">For</legend>
            {data.badgeTypes.map((b) => (
              <label key={b.key} className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2 text-xs ${badge === b.key ? "border-brand-500 bg-brand-50" : "border-slate-200 hover:bg-slate-50"}`}>
                <input type="radio" name="recognise-badge" value={b.key} checked={badge === b.key} onChange={() => setBadge(b.key)} className="sr-only" />
                <BadgeIcon badge={b.key} className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
                <span><span className="block font-semibold text-slate-900">{b.name}</span><span className="text-slate-500">{b.meaning}</span></span>
              </label>
            ))}
          </fieldset>
          <label className="block text-xs font-medium text-slate-600">
            What they did well
            <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={280} rows={2} placeholder="Covered my Saturday at short notice" className="mt-1 block w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900" />
          </label>
          <p className="text-xs text-slate-500">About their work only. Leave out anything about the people you support.</p>
          <Notice message={message?.text ?? null} tone={message?.tone} />
          <button className={`${btn} bg-ink text-white hover:bg-slate-800`} disabled={!to || note.trim().length < 2 || busy} onClick={send}>Recognise{to ? ` ${to.name}` : ""}</button>
        </div>
      )}
    </section>
  );
}

function BadgeShelf({ badges }: { badges: Badge[] }) {
  return (
    <section className={card}>
      <h2 className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 text-sm font-semibold"><Medal className="h-4 w-4 text-brand-600" />Your badges{badges.length > 0 ? <span className="rounded-full bg-brand-50 px-2 text-xs text-brand-700">{badges.length}</span> : null}</h2>
      {badges.length === 0 ? (
        <p className="p-6 text-sm text-slate-500">When a co-worker or your manager recognises your work, your badges appear here.</p>
      ) : (
        <ul className="grid gap-3 p-4 sm:grid-cols-2">
          {badges.map((b) => (
            <li key={b.id} className="flex gap-3 rounded-xl border border-slate-200 bg-gradient-to-br from-white to-brand-50/40 p-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-600 text-white"><BadgeIcon badge={b.badge} /></span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">{b.name}{b.points > 0 ? <span className="ml-1.5 text-xs font-medium text-emerald-700">+{b.points}</span> : null}</p>
                <p className="text-sm text-slate-700">“{b.note}”</p>
                <p className="mt-0.5 text-xs text-slate-500">{b.byName} · {ago(b.createdAt)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Offers({ offers, api, refresh }: { offers: Offer[]; api: Api; refresh: () => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  if (offers.length === 0) return null;

  async function open(offer: Offer) {
    setBusy(offer.id);
    setError(null);
    try {
      await api(`/api/embed/peak/offers/${offer.id}`, {});
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className={card}>
      <h2 className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 text-sm font-semibold"><Tag className="h-4 w-4 text-brand-600" />Perks for you</h2>
      <p className="px-4 pt-3 text-xs text-slate-500">From Aultrum&apos;s partners, for everyone on Peak. They don&apos;t use your Chorals.</p>
      {error ? <div className="px-4 pt-3"><Notice message={error} /></div> : null}
      <ul className="grid gap-3 p-4 sm:grid-cols-2">
        {offers.map((o) => (
          <li key={o.id} className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-400">{o.partner} · {CATEGORY[o.category] ?? o.category}</p>
                <p className="text-sm font-semibold text-slate-900">{o.title}</p>
              </div>
              <span className="shrink-0 rounded-lg bg-emerald-50 px-2 py-1 text-xs font-bold text-emerald-800">{o.headline}</span>
            </div>
            {o.description ? <p className="text-sm text-slate-600">{o.description}</p> : null}
            {o.expiresAt ? <p className="text-xs text-slate-500">Ends {new Date(o.expiresAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</p> : null}
            {o.claimed ? (
              <div className="mt-auto flex flex-wrap items-center gap-2">
                {o.code ? (
                  <button type="button" className={`${btn} border border-dashed border-slate-300 font-mono text-slate-800 hover:bg-slate-50`} onClick={() => { void navigator.clipboard?.writeText(o.code ?? ""); setCopied(o.id); }}>
                    {o.code}<Copy className="h-3.5 w-3.5" />{copied === o.id ? <span className="font-sans text-xs text-emerald-700">Copied</span> : null}
                  </button>
                ) : null}
                {o.url ? <a href={o.url} target="_blank" rel="noreferrer" className={`${btn} bg-ink text-white hover:bg-slate-800`}>Use offer<ExternalLink className="h-3.5 w-3.5" /></a> : null}
              </div>
            ) : (
              <button type="button" className={`${btn} mt-auto self-start bg-ink text-white hover:bg-slate-800`} disabled={busy === o.id} onClick={() => open(o)}>Get offer</button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

interface CashOutRow { id: string; name: string; email: string | null; amountPence: number; points: number; reward: string; approvedAt: string | null; approvedBy: string | null; paidAt: string | null; paidBy: string | null }
interface CashOutData { unpaid: CashOutRow[]; paid: CashOutRow[]; totalPence: number; csv: string }

/** Approved cash-outs the organisation pays through its own payroll. */
function CashOuts({ api, version }: { api: Api; version: string }) {
  const [data, setData] = useState<CashOutData | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: "red" | "green" } | null>(null);
  const [showPaid, setShowPaid] = useState(false);

  const load = useCallback(async () => {
    const next = await api<CashOutData>("/api/embed/peak/cashouts");
    setData(next);
    setChosen(new Set(next.unpaid.map((r) => r.id)));
  }, [api]);
  // Reload whenever a reward is approved.
  useEffect(() => { void load().catch(() => undefined); }, [load, version]);

  if (!data || (data.unpaid.length === 0 && data.paid.length === 0)) return null;
  const selected = data.unpaid.filter((r) => chosen.has(r.id));
  const selectedPence = selected.reduce((n, r) => n + r.amountPence, 0);

  function download() {
    const url = URL.createObjectURL(new Blob([data!.csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `peak-cash-outs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function markPaid() {
    if (selected.length === 0) return;
    if (!window.confirm(`Mark ${selected.length} cash-out${selected.length === 1 ? "" : "s"} (${pounds(selectedPence)}) as paid? Only do this once they've gone through payroll.`)) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await api<{ count: number }>("/api/embed/peak/cashouts", { ids: selected.map((r) => r.id) });
      setMessage({ text: `Marked ${res.count} as paid.`, tone: "green" });
      await load();
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : "That didn't work", tone: "red" });
    } finally {
      setBusy(false);
    }
  }

  const toggle = (id: string) => setChosen((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  return (
    <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold"><Banknote className="h-4 w-4 text-brand-600" />Cash-outs to pay{data.unpaid.length > 0 ? <span className="rounded-full bg-amber-100 px-2 text-xs text-amber-800">{data.unpaid.length} · {pounds(data.totalPence)}</span> : null}</h2>
        {data.unpaid.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            <button type="button" className={`${btn} border border-slate-300 text-slate-700 hover:bg-slate-50`} onClick={download}><Download className="h-4 w-4" />Download for payroll</button>
            <button type="button" className={`${btn} bg-ink text-white hover:bg-slate-800`} disabled={busy || selected.length === 0} onClick={markPaid}><Check className="h-4 w-4" />Mark {selected.length === data.unpaid.length ? "all" : selected.length} paid</button>
          </div>
        ) : null}
      </div>
      <p className="px-4 pt-3 text-xs text-slate-500">Cash-outs are earnings: pay them through your payroll so tax and National Insurance are taken, then mark them paid here.</p>
      {message ? <div className="px-4 pt-3"><Notice message={message.text} tone={message.tone} /></div> : null}
      {data.unpaid.length === 0 ? (
        <p className="px-4 py-4 text-sm text-slate-500">Nothing to pay. Approved cash-outs will appear here.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {data.unpaid.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
              <label className="flex min-w-0 cursor-pointer items-center gap-3">
                <input type="checkbox" checked={chosen.has(r.id)} onChange={() => toggle(r.id)} className="h-4 w-4" />
                <span className="min-w-0"><span className="block truncate text-slate-800">{r.name}: {r.reward}</span><span className="text-xs text-slate-500">Approved {r.approvedAt ? ago(r.approvedAt) : ""}{r.approvedBy ? ` by ${r.approvedBy}` : ""}{r.email ? "" : " · no email in People"}</span></span>
              </label>
              <span className="tabular-nums font-semibold text-slate-800">{pounds(r.amountPence)}</span>
            </li>
          ))}
        </ul>
      )}
      {data.paid.length > 0 ? (
        <div className="border-t border-slate-100 px-4 py-2.5">
          <button type="button" className="text-xs font-medium text-slate-500 hover:text-slate-800" onClick={() => setShowPaid((v) => !v)}>{showPaid ? "Hide" : "Show"} recently paid ({data.paid.length})</button>
          {showPaid ? (
            <ul className="mt-2 space-y-1.5">
              {data.paid.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3 text-xs text-slate-600">
                  <span className="min-w-0 truncate">{r.name}: {r.reward} · paid {r.paidAt ? ago(r.paidAt) : ""}{r.paidBy ? ` by ${r.paidBy}` : ""}</span>
                  <span className="tabular-nums">{pounds(r.amountPence)}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
