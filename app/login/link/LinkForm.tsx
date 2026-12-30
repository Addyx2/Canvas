"use client";

import { useActionState } from "react";

import { buttonClass, inputClass, labelClass } from "@/components/ui";

import { linkAction, type LinkState } from "./actions";

export function LinkForm() {
  const [state, action, pending] = useActionState<LinkState, FormData>(linkAction, {});
  return (
    <form action={action} className="space-y-4">
      <div>
        <label htmlFor="password" className={labelClass}>Elements password</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required autoFocus className={`mt-1 ${inputClass}`} />
      </div>
      {state.error ? <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p> : null}
      <button type="submit" disabled={pending} className={`${buttonClass} w-full py-2.5`}>{pending ? "Linking…" : "Link and sign in"}</button>
    </form>
  );
}
