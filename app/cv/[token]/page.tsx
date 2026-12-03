import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { cvByToken, cvView } from "@/lib/peak/cv";

import { PrintButton } from "./PrintButton";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Peak CV", robots: { index: false, follow: false } };

/** A carer's Peak CV (D51): open to anyone only while the carer shares it. */
export default async function PeakCvPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ exp?: string; sig?: string }> }) {
  const [{ token }, { exp, sig }] = await Promise.all([params, searchParams]);
  const cv = await cvByToken(token, exp, sig);
  if (!cv) notFound();
  const v = await cvView(cv.memberId, cv);
  const h2 = "mb-2 mt-6 text-xs font-semibold uppercase tracking-wide text-slate-500";

  return (
    <main className="mx-auto max-w-2xl px-4 py-8 text-slate-900 sm:px-6 print:py-0">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">Peak CV</p>
          <h1 className="font-display text-3xl font-semibold">{v.name}</h1>
          {v.timeInCare ? <p className="mt-1 text-sm text-slate-600">Working in care for {v.timeInCare.toLowerCase()}</p> : null}
          {v.headline ? <p className="mt-3 max-w-prose text-base text-slate-800">{v.headline}</p> : null}
        </div>
        <PrintButton />
      </header>

      {v.places?.length ? (
        <section>
          <h2 className={h2}>Where they&apos;ve worked</h2>
          <ul className="space-y-1.5">
            {v.places.map((p) => (
              <li key={`${p.name}-${p.since}`} className="flex justify-between gap-4 text-sm">
                <span className="font-medium">{p.name}</span>
                <span className="text-slate-600">since {p.since}{p.visits ? ` · ${p.visits.toLocaleString("en-GB")} visits` : ""}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {v.visits ? (
        <section>
          <h2 className={h2}>Visits and time keeping</h2>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-slate-200 p-3"><p className="font-mono text-2xl font-bold tabular-nums">{v.visits.completed.toLocaleString("en-GB")}</p><p className="text-xs text-slate-500">visits completed</p></div>
            <div className="rounded-xl border border-slate-200 p-3"><p className="font-mono text-2xl font-bold tabular-nums">{v.visits.onTimePercent === null ? "–" : `${v.visits.onTimePercent}%`}</p><p className="text-xs text-slate-500">clocked in on time</p></div>
          </div>
        </section>
      ) : null}

      {v.praise && (v.praise.praise > 0 || v.praise.recognition.length > 0) ? (
        <section>
          <h2 className={h2}>Praise and recognition</h2>
          {v.praise.praise > 0 ? <p className="text-sm">Praised {v.praise.praise === 1 ? "once" : `${v.praise.praise.toLocaleString("en-GB")} times`} by families and managers.</p> : null}
          {v.praise.recognition.length ? (
            <ul className="mt-2 flex flex-wrap gap-2">
              {v.praise.recognition.map((r) => <li key={r.name} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-800">{r.name}{r.count > 1 ? ` ×${r.count}` : ""}</li>)}
            </ul>
          ) : null}
        </section>
      ) : null}

      {v.training?.length ? (
        <section>
          <h2 className={h2}>Checks and training</h2>
          <ul className="space-y-1 text-sm">{v.training.map((t) => <li key={t.title} className="flex justify-between gap-4"><span>{t.title}</span><span className="shrink-0 text-slate-500">{t.on}</span></li>)}</ul>
        </section>
      ) : null}

      {v.milestones?.length ? (
        <section>
          <h2 className={h2}>Milestones</h2>
          <ul className="space-y-1 text-sm">{v.milestones.map((m) => <li key={m.title} className="flex justify-between gap-4"><span>{m.title}</span><span className="shrink-0 text-slate-500">{m.on}</span></li>)}</ul>
        </section>
      ) : null}

      <footer className="mt-8 border-t border-slate-200 pt-3 text-xs text-slate-500">
        Built by Peak from records kept by the employers named, as of {v.asOf}. It shows work done, never anything about the people cared for. The carer chooses what&apos;s on it and who sees it. Prototype.
      </footer>
    </main>
  );
}
