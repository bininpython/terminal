import type { Quote } from "./forecast";
const base = "https://api.exchange.coinbase.com/products/BTC-USD/";
async function get(path: string, ttl: number) {
  const r = await fetch(base + path, {
    ...(ttl ? { next: { revalidate: ttl } } : { cache: "no-store" as const }),
    redirect: "error",
    signal: AbortSignal.timeout(8500),
  });
  if (!r.ok) throw Error("Coinbase " + r.status);
  return r.json();
}
export async function bitcoin() {
  const t = await get("ticker", 0);
  const current = { time: Date.parse(t.time), price: Number(t.price) };
  if (
    !Number.isFinite(current.time) ||
    !Number.isFinite(current.price) ||
    current.price <= 0
  )
    throw Error("BTC/USD inválido");
  return { current };
}
export function candles(data: unknown, seconds: number, now: number) {
  if (!Array.isArray(data)) throw Error("Velas indisponíveis");
  const points = new Map<number, Quote>();
  for (const row of data) {
    if (!Array.isArray(row)) continue;
    const [t, l, h, , p] = row;
    const time = (t + seconds) * 1000;
    if (
      Number.isSafeInteger(t) &&
      t % seconds === 0 &&
      time <= now &&
      [l, h, p].every((x) => Number.isFinite(x) && x > 0) &&
      p >= l &&
      p <= h
    )
      points.set(time, { time, price: p });
  }
  return [...points.values()].sort((a, b) => a.time - b.time);
}
/** Velas de 1 minuto com máxima e mínima (fallback quando o Supabase falha). */
export function minuteBars(data: unknown, now: number) {
  if (!Array.isArray(data)) return [];
  return data
    .filter(
      (row): row is number[] =>
        Array.isArray(row) &&
        Number.isSafeInteger(row[0]) &&
        row[0] % 60 === 0 &&
        (row[0] + 60) * 1000 <= now &&
        [row[1], row[2], row[4]].every((x) => Number.isFinite(x) && x > 0) &&
        row[1] <= row[4] &&
        row[4] <= row[2],
    )
    .map(([t, low, high, , close]) => ({
      time: (t + 60) * 1000,
      close,
      high,
      low,
    }))
    .sort((a, b) => a.time - b.time);
}
export async function bitcoinData(withBars = true) {
  const [daily, short] = await Promise.all([
    get("candles?granularity=86400", 900).catch(() => []),
    withBars ? get("candles?granularity=60", 30).catch(() => []) : [],
  ]);
  const now = Date.now();
  return {
    points: candles(daily, 86400, now).map((p) => ({
      date: new Date(p.time - 1).toISOString().slice(0, 10),
      value: p.price,
    })),
    bars: minuteBars(short, now),
  };
}
/** Velas OHLC fechadas da Coinbase (até 300), em ordem cronológica. */
export async function ohlc(granularity: 60 | 300 | 900 | 3600 | 21600 | 86400) {
  const now = Date.now();
  const data = await get("candles?granularity=" + granularity, 0);
  if (!Array.isArray(data)) throw Error("Velas indisponíveis");
  return data
    .filter(
      (row): row is number[] =>
        Array.isArray(row) &&
        Number.isSafeInteger(row[0]) &&
        // A Coinbase leva alguns segundos para consolidar a vela recém-fechada.
        (row[0] + granularity) * 1000 <= now - 30000 &&
        [row[1], row[2], row[3], row[4]].every(
          (x) => Number.isFinite(x) && x > 0,
        ) &&
        row[1] <= Math.min(row[3], row[4]) &&
        row[2] >= Math.max(row[3], row[4]),
    )
    .map(([t, low, high, open, close]) => ({
      time: (t + granularity) * 1000,
      open,
      high,
      low,
      close,
    }))
    .sort((a, b) => a.time - b.time);
}
