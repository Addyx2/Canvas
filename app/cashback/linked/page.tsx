export const metadata = { title: "Card linked" };

/** Where the cashback provider sends a carer back after linking a card. */
export default function CardLinkedPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-3 px-6 text-center">
      <h1 className="font-display text-2xl font-semibold text-slate-900">Thanks, you&apos;re all set</h1>
      <p className="text-sm text-slate-600">
        Once the provider confirms your card, Peak shows it as linked. Shop as usual at partner stores and cashback comes to you, with nothing to claim. You can close this tab and go back to Peak.
      </p>
    </main>
  );
}
