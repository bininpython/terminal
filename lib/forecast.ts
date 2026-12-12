import { DateTime } from "luxon";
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

export { simulate, distribution } from "./quant/model";
