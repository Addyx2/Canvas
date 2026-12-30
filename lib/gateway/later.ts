import { after } from "next/server";

/** Carries on with something once the answer has gone out. */
export function later(work: () => Promise<unknown>): void {
  const task = () => work().catch((error) => console.error("gateway work failed", error));
  try {
    after(task);
  } catch {
    // Outside a request (scripts and tests): start now.
    void task();
  }
}
