import { DateTime } from "luxon";
import type { Point } from "./gold";
import type { Reports, Entry } from "./types";
import { agencies, zone } from "./config";
export const hour = 3600000;
export type Quote = { price: number; time: number };
export function quote(raw: {
  symbol: string;
  currency: string;
  price: number;
  updatedAt: string;
}): Quote {
  const time = Date.parse(raw.updatedAt);
  if (
    raw.symbol !== "XAU" ||
    raw.currency !== "USD" ||
    !Number.isFinite(raw.price) ||
    raw.price <= 0 ||
    !Number.isFinite(time) ||
    !raw.updatedAt.endsWith("Z")
  )
    throw Error("Cotação inválida");
  return { time, price: raw.price };
}
export function warning(q: Quote, now: number) {
  if (!now) return "Sem sincronização";
  if (q.time > now + 5000) return "Horário da cotação à frente do servidor";
  if (now - q.time > 120000) return "Cotação defasada";
  // Exclui também horizontes que atravessam a pausa diária.
  for (const t of [now, now + hour]) {
    const d = DateTime.fromMillis(t, { zone: "America/New_York" });
    if (
      d.weekday === 6 ||
      (d.weekday === 5 && d.hour >= 17) ||
      (d.weekday === 7 && d.hour < 18) ||
      d.hour === 17
    )
      return "Janela de possível fechamento";
  }
  return "";
}
export function collect(history: Quote[], q: Quote) {
  const recent = history.filter(
    (p) => p.time > q.time - 8 * hour && p.time < q.time,
  );
  if (recent.length && q.time - recent.at(-1)!.time < 295000) return recent;
  return [...recent, q];
}
function variance(rs: number[]) {
  const mean = rs.reduce((s, r) => s + r, 0) / rs.length;
  return rs.reduce((sum, r) => sum + (r - mean) ** 2, 0) / (rs.length - 1);
}
function day(time: number) {
  return DateTime.fromMillis(time, { zone }).toISODate()!;
}
export function estimate(
  points: Point[],
  history: Quote[],
  data: Reports | null,
  now: number,
) {
  const valid = points.filter((p) => p.date <= day(now)).slice(-121);
  const returns = valid
    .slice(1)
    .map((p, i) => ({
      from: valid[i].date,
      to: p.date,
      r: Math.log(p.value / valid[i].value),
    }));
  const intraday: number[] = [];
  for (let i = history.length - 1; i > 0; i--) {
    const a = history[i - 1],
      b = history[i],
      dt = b.time - a.time;
    if (
      dt < 295000 ||
      dt > 390000 ||
      b.time > now + 5000 ||
      now - b.time > 8 * hour
    )
      break;
    intraday.push(Math.log(b.price / a.price) * Math.sqrt(hour / dt));
  }
  const direct =
    intraday.length >= 36 &&
    now - history.at(-1)!.time < 390000 &&
    variance(intraday) > 0;
  const daily = returns.length >= 60 ? variance(returns.map((x) => x.r)) : 0;
  const base = direct ? variance(intraday) : daily / 23;
  if (!Number.isFinite(base) || base <= 0) return null;
  const available = agencies.filter(
    (a) => data?.[a].state === "ok" && now - (data[a].checked || 0) < 900000,
  );
  const items = available.flatMap((a) => data![a].items);
  const nearby = items.filter(
    (e) =>
      e.time > now - hour && e.time <= (e.agency === "Fed" ? now : now + hour),
  );
  const group = (e: Entry) => e.agency + ":" + e.tag;
  const groups = new Set(nearby.map(group));
  const dates = new Set(
    items
      .filter((e) => e.time < now - hour && groups.has(group(e)))
      .map((e) => day(e.time)),
  );
  // Proxy diário. Cada intervalo entra uma única vez, mesmo com eventos simultâneos.
  const sample = returns.filter((x) => dates.has(x.from)).map((x) => x.r);
  const adjusted = sample.length >= 12 && daily > 0;
  const factor = adjusted
    ? Math.sqrt(
        ((sample.length * variance(sample)) / daily + 30) /
          (sample.length + 30),
      )
    : 1;
  return {
    sigma: Math.sqrt(base) * factor,
    factor,
    adjusted,
    nearby,
    available,
    comparable: sample.length,
    direct,
    count: direct ? intraday.length : returns.length,
    last: valid.at(-1)?.date,
  };
}
export const paths = 50000;
export function simulate(start: number, target: number, sigma: number) {
  if (
    ![start, target, sigma].every((n) => Number.isFinite(n) && n > 0) ||
    target === start
  )
    throw Error("Parâmetros inválidos");
  const upper = target > start;
  const barrier = Math.abs(Math.log(target / start));
  let seed = 0x2f42b931;
  function random() {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return ((seed >>> 0) + 0.5) / 4294967296;
  }
  const ends = new Float64Array(paths);
  let touch = 0,
    finish = 0;
  for (let i = 0; i < paths; i++) {
    const normal =
      Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
    const x = sigma * normal - (sigma * sigma) / 2;
    ends[i] = start * Math.exp(x);
    const toward = upper ? x : -x;
    // Ponte browniana no log-preço condicionada ao ponto final.
    if (toward >= barrier) {
      finish++;
      touch++;
    } else if (
      random() < Math.exp((-2 * barrier * (barrier - toward)) / (sigma * sigma))
    )
      touch++;
  }
  ends.sort();
  return {
    touch: touch / paths,
    finish: finish / paths,
    low: ends[paths / 10],
    median: ends[paths / 2],
    high: ends[(paths * 9) / 10],
  };
}
