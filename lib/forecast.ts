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
export function warning(q: Quote, now: number, minutes = 60, btc = false) {
  if (!now) return "Sem sincronização";
  if (q.time > now + 5000) return "Horário da cotação à frente do servidor";
  if (now - q.time > 120000) return "Cotação defasada";
  if (btc) return "";
  // Exclui também horizontes que atravessam a pausa diária.
  for (const t of [now, now + Math.min(60, minutes) * 60000]) {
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
  minutes = 60,
  btc = false,
) {
  const today = day(now);
  const valid = points.filter((p) => p.date <= today).slice(-121);
  const returns = valid.slice(1).map((p, i) => ({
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
      (!btc && (warning(a, a.time, 0) || warning(b, b.time, 0))) ||
      dt < 240000 ||
      dt > 390000 ||
      b.time > now + 5000 ||
      now - b.time > 8 * hour
    )
      break;
    intraday.push(Math.log(b.price / a.price) * Math.sqrt(hour / dt));
  }
  const direct =
    minutes <= 480 &&
    intraday.length >= 36 &&
    now - history.at(-1)!.time < 390000 &&
    variance(intraday) > 0;
  const daily = returns.length >= 60 ? variance(returns.map((x) => x.r)) : 0;
  const base = direct ? variance(intraday) : daily / (btc ? 24 : 23);
  if (!Number.isFinite(base) || base <= 0) return null;
  const available = agencies.filter(
    (a) => data?.[a].state === "ok" && now - (data[a].checked || 0) < 900000,
  );
  const items = available.flatMap((a) => data![a].items);
  const nearby = items.filter(
    (e) =>
      e.time > now - hour &&
      e.time <= (e.agency === "Fed" ? now : now + minutes * 60000),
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
  // Shrink the recent observed log-return trend toward zero with 96 prior intervals.
  const drift = direct
    ? (intraday.slice(0, 24).reduce((a, b) => a + b, 0) * Math.sqrt(12)) /
      (Math.min(24, intraday.length) + 96)
    : 0;
  const effective =
    minutes <= 60
      ? factor
      : Math.sqrt(
          1 +
            (factor ** 2 - 1) *
              Math.min(
                1,
                (Math.max(1, new Set(nearby.map((e) => day(e.time))).size) *
                  60) /
                  minutes,
              ),
        );
  return {
    drift,
    sigma: Math.sqrt(base) * effective,
    factor: effective,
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
export function simulate(
  start: number,
  target: number | null,
  sigma: number,
  drift = 0,
) {
  if (
    ![start, target ?? start, sigma].every(
      (n) => Number.isFinite(n) && n > 0,
    ) ||
    target === start ||
    !Number.isFinite(drift)
  )
    throw Error("Parâmetros inválidos");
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
    const x = drift + sigma * normal - (sigma * sigma) / 2;
    ends[i] = start * Math.exp(x);
  }
  ends.sort();
  const median = ends[paths / 2];
  // O automático usa exatamente a mediana exibida em centavos.
  const goal = target ?? Number(median.toFixed(2));
  const upper = goal > start;
  const barrier = Math.abs(Math.log(goal / start));
  const bandLow = Math.floor(median * 0.999 * 100) / 100,
    bandHigh = Math.ceil(median * 1.001 * 100) / 100;
  let above = 0,
    inside = 0;
  for (const p of ends) {
    // Probabilidade condicional de cruzamento entre o início e o fim de cada trajetória.
    const toward = (upper ? 1 : -1) * Math.log(p / start);
    if (toward >= barrier) {
      finish++;
      touch++;
    } else
      touch += Math.exp((-2 * barrier * (barrier - toward)) / (sigma * sigma));
    if (p > start) above++;
    if (p >= bandLow && p <= bandHigh) inside++;
  }
  return {
    up: above / paths,
    down: 1 - above / paths,
    bandLow,
    bandHigh,
    inside: inside / paths,
    goal,
    touch: touch / paths,
    finish: finish / paths,
    low: ends[paths / 10],
    median: ends[paths / 2],
    high: ends[(paths * 9) / 10],
  };
}

export function tradingHours(start: number, minutes: number) {
  const end = start + minutes * 60000;
  let day = DateTime.fromMillis(start, { zone: "America/New_York" }).startOf(
    "day",
  );
  let duration = 0;
  while (+day < end) {
    const next = day.plus({ days: 1 });
    function overlap(a: number, b: number) {
      return Math.max(0, Math.min(end, b) - Math.max(start, a));
    }
    if (day.weekday <= 5) duration += overlap(+day, +day.set({ hour: 17 }));
    if (day.weekday <= 4 || day.weekday === 7)
      duration += overlap(+day.set({ hour: 18 }), +next);
    day = next;
  }
  return duration / hour;
}
export type RequestMode = "manual" | "auto";
export const units = { min: 1, h: 60, d: 1440, sem: 10080 };
export function horizon(
  mode: RequestMode,
  n: number,
  unit: keyof typeof units,
) {
  if (mode === "auto") return 30;
  if (
    mode !== "manual" ||
    !Number.isSafeInteger(n) ||
    n <= 0 ||
    !Object.hasOwn(units, unit) ||
    n * units[unit] > 525600
  )
    throw Error("Prazo inválido");
  return n * units[unit];
}
