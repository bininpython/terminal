import { bitcoin } from "../../../lib/btc";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    return Response.json(await bitcoin(), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return Response.json({ error: "BTC/USD indisponível" }, { status: 503 });
  }
}
