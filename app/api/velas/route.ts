import { candles } from "../../../lib/candles";
import { market } from "../../../lib/archive";
import { FRAMES, type Frame } from "../../../lib/quant/sniper";
import type { Asset } from "../../../lib/quant/model";
export const dynamic = "force-dynamic";
/** Velas fechadas recentes do tempo gráfico, para o gráfico ao vivo do Sniper. */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const asset = q.get("asset") as Asset,
    frame = q.get("frame") as Frame;
  if (!["XAUUSD", "BTCUSD"].includes(asset) || !Object.hasOwn(FRAMES, frame))
    return Response.json({ error: "Parâmetros inválidos" }, { status: 400 });
  // O ouro (e o fallback do BTC) usa as velas de 1 minuto do Supabase.
  const db = await market(asset);
  const bars = (db?.bars ?? []).map(([time, close, low, high]) => ({
    time,
    close,
    low,
    high,
  }));
  const c = await candles(asset, frame, bars).catch(() => []);
  if (!c.length) return Response.json({ error: "Sem velas" }, { status: 503 });
  return Response.json(
    c.slice(-120).map((x) => [x.time, x.open, x.high, x.low, x.close]),
    { headers: { "Cache-Control": "public, max-age=10, s-maxage=20" } },
  );
}
