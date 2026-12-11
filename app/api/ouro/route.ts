import { align } from "../../../lib/gold";
import { getCache } from "@vercel/functions";
export const dynamic = "force-dynamic";
async function read(path: string) {
  const r = await fetch(
    "https://api.nbp.pl/api/" + path + "/last/180/?format=json",
    { cache: "no-store", signal: AbortSignal.timeout(8500), redirect: "error" },
  );
  if (!r.ok) throw Error("NBP " + r.status);
  return r.json();
}
export async function GET() {
  const cache = getCache(),
    key = "ouro-usd-v1";
  const last = (await cache.get(key).catch(() => null)) as {
    checked: number;
    points: ReturnType<typeof align>;
  } | null;
  const send = (data: unknown) =>
    Response.json(data, {
      headers: { "Cache-Control": "public, max-age=60, s-maxage=300" },
    });
  if (last && Date.now() - last.checked < 3600000) return send(last);
  try {
    const [gold, fx] = await Promise.all([
      read("cenyzlota"),
      read("exchangerates/rates/a/usd"),
    ]);
    const points = align(gold, fx);
    if (points.length < 121) throw Error("Histórico insuficiente");
    const data = { points, checked: Date.now() };
    await cache.set(key, data, { ttl: 172800 }).catch(() => undefined);
    return send(data);
  } catch {
    return last
      ? send({ ...last, stale: true })
      : Response.json({ error: "NBP indisponível" }, { status: 503 });
  }
}
