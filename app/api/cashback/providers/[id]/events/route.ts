import { handleProviderEvent, PROVIDER_SIGNATURE_HEADER, providerEvent, verifyProvider } from "@/lib/peak/cashback-provider";

export const dynamic = "force-dynamic";

/** A cashback provider reports card links and purchases, signed (docs/CASHBACK_PROVIDER.md). */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await request.text();
  const provider = await verifyProvider(id, body, request.headers.get(PROVIDER_SIGNATURE_HEADER));
  if (!provider) return Response.json({ error: "Bad signature" }, { status: 401 });
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return Response.json({ error: "Body must be JSON" }, { status: 400 });
  }
  const parsed = providerEvent.safeParse(json);
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Unknown event" }, { status: 400 });
  const result = await handleProviderEvent(provider.id, parsed.data);
  return Response.json(result.body, { status: result.status });
}
