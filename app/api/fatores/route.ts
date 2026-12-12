import { market } from "../../../lib/archive";
import { macro } from "../../../lib/quant/rates";
import type { Factors } from "../../../lib/quant/rates";
export const dynamic = "force-dynamic";
/** Juros, Fed e volatilidade implícita coletados pelo Supabase. */
export async function GET() {
  const data = await market("BTCUSD");
  if (!data)
    return Response.json({ error: "Fatores indisponíveis" }, { status: 503 });
  const now = Date.now();
  return Response.json(
    { ...macro(data.factors as Factors, now), checked: now },
    { headers: { "Cache-Control": "public, max-age=60, s-maxage=600" } },
  );
}
