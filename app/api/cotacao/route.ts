import { getCache } from "@vercel/functions";
import { collect, quote, warning, type Quote } from "../../../lib/forecast";
export const dynamic = "force-dynamic";
export async function GET() {
  const cache = getCache();
  const key = "xauusd-spot-v1";
  const prev = (await cache.get(key).catch(() => null)) as {
    current: Quote;
    history: Quote[];
    checked: number;
  } | null;
  const send = (data: unknown) =>
    Response.json(data, {
      headers: { "Cache-Control": "public, max-age=10, s-maxage=30" },
    });
  if (prev && Date.now() - prev.checked < 30000) return send(prev);
  try {
    const response = await fetch("https://api.gold-api.com/price/XAU", {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(6500),
    });
    if (!response.ok) throw Error();
    const current = quote(await response.json());
    const checked = Date.now();
    const history = warning(current, checked, 0)
      ? []
      : collect(prev?.history || [], current);
    const result = { current, checked, history };
    await cache.set(key, result, { ttl: 32400 }).catch(() => undefined);
    return send(result);
  } catch {
    return prev
      ? send({ ...prev, stale: true })
      : Response.json({ error: "Sem cotação" }, { status: 503 });
  }
}
