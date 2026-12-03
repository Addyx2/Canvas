"use client";

import { useActionState } from "react";

import { buttonClass, inputClass, labelClass } from "@/components/ui";

import { addPartnerAction, addProviderAction, recordPurchaseAction, type CashbackFormState } from "./actions";

function Result({ state }: { state: CashbackFormState }) {
  return state.error ? <p role="alert" className="text-sm text-red-700">{state.error}</p> : state.ok ? <p role="status" className="text-sm text-emerald-700">{state.ok}</p> : null;
}

export function PartnerForm() {
  const [state, action, pending] = useActionState<CashbackFormState, FormData>(addPartnerAction, {});
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <label className={labelClass}>Store<input name="name" required maxLength={80} placeholder="Corner Grocers" className={`${inputClass} mt-1`} /></label>
      <label className={labelClass}>Cashback %<input name="rate" type="number" required min={0.01} max={50} step="0.01" placeholder="3" className={`${inputClass} mt-1`} /></label>
      <label className={`${labelClass} lg:col-span-2`}>Details<input name="description" maxLength={200} placeholder="Groceries, in store and online" className={`${inputClass} mt-1`} /></label>
      <label className={`${labelClass} sm:col-span-2`}>Link<input name="url" type="url" maxLength={400} placeholder="https://" className={`${inputClass} mt-1`} /></label>
      <label className={`${labelClass} sm:col-span-2`}>Provider&apos;s store reference<input name="merchantRef" maxLength={120} placeholder="As the cashback provider names this store" className={`${inputClass} mt-1 font-mono`} /></label>
      <div className="flex flex-wrap items-center gap-4 sm:col-span-2 lg:col-span-4">
        <button type="submit" disabled={pending} className={buttonClass}>{pending ? "Adding…" : "Add store"}</button>
        <Result state={state} />
      </div>
    </form>
  );
}

export function PurchaseForm({ partners, members }: { partners: { id: string; label: string }[]; members: { value: string; label: string }[] }) {
  const [state, action, pending] = useActionState<CashbackFormState, FormData>(recordPurchaseAction, {});
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
      <label className={labelClass}>Store
        <select name="partnerId" required defaultValue="" className={`${inputClass} mt-1`}><option value="" disabled>Choose</option>{partners.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
      </label>
      <label className={labelClass}>Carer
        <select name="member" required defaultValue="" className={`${inputClass} mt-1`}><option value="" disabled>Choose</option>{members.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</select>
      </label>
      <label className={labelClass}>Spent £<input name="spend" type="number" required min={0.01} step="0.01" className={`${inputClass} mt-1`} /></label>
      <label className={labelClass}>Date<input name="purchasedAt" type="date" required className={`${inputClass} mt-1`} /></label>
      <label className={labelClass}>Store reference<input name="reference" required maxLength={80} className={`${inputClass} mt-1 font-mono`} /></label>
      <div className="flex flex-wrap items-center gap-4 sm:col-span-2 lg:col-span-5">
        <button type="submit" disabled={pending} className={buttonClass}>{pending ? "Recording…" : "Record purchase"}</button>
        <Result state={state} />
      </div>
    </form>
  );
}

export function ProviderForm() {
  const [state, action, pending] = useActionState<CashbackFormState, FormData>(addProviderAction, {});
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2">
      <label className={labelClass}>Provider<input name="name" required maxLength={80} placeholder="Card-linked offers provider" className={`${inputClass} mt-1`} /></label>
      <label className={labelClass}>Card-linking page<input name="linkUrl" type="url" required maxLength={400} placeholder="https://" className={`${inputClass} mt-1`} /></label>
      <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
        <button type="submit" disabled={pending} className={buttonClass}>{pending ? "Connecting…" : "Connect provider"}</button>
        <Result state={state} />
      </div>
      {state.secret ? (
        <dl className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm sm:col-span-2">
          <div><dt className="font-medium text-slate-900">Send purchase reports to</dt><dd className="break-all font-mono text-xs">{state.eventsPath}</dd></div>
          <div><dt className="font-medium text-slate-900">Signing secret (shown once)</dt><dd className="break-all font-mono text-xs">{state.secret}</dd></div>
        </dl>
      ) : null}
    </form>
  );
}
