import { DateTime } from "luxon";
import { GET as market } from "../app/api/cotacao/route";
import { GET as daily } from "../app/api/ouro/route";
import { GET as btcPrice } from "../app/api/btc/route";
import { reports } from "./data";
import { market as stored, type Market } from "./archive";
import { bitcoinData } from "./btc";
import { hour, tradingHours, warning, type Quote } from "./forecast";
import { model, type Asset } from "./quant/model";
import type { Bar } from "./quant/vol";
import type { Factors } from "./quant/rates";
import type { Point } from "./gold";
import type { Reports } from "./types";

export type Context = {
  asset: Asset;
  btc: boolean;
  time: number;
  quote: Quote;
  rawStale: boolean;
  points: Point[];
  dailyStale: boolean;
  data: Reports;
  db: Market | null;
  bars: Bar[];
  range: boolean;
  source: string;
};
const nyHour = (t: number) =>
  DateTime.fromMillis(t, { zone: "America/New_York" }).hour;

/** Cotação, séries, agendas e dados do Supabase usados pelo motor. */
export async function loadContext(asset: Asset): Promise<Context | null> {
  const btc = asset === "BTCUSD";
  const [raw, series, data, db] = await Promise.all([
    (btc ? btcPrice() : market()).then((r) => r.json()),
    btc ? bitcoinData(false) : daily().then((r) => r.json()),
    reports(),
    stored(asset),
  ]);
  const time = Date.now();
  if (!raw.current) return null;
  const points: Point[] = series.points || [];
  let bars: Bar[] = [],
    range = btc,
    source = "Supabase";
  if (db?.bars.length) {
    bars = db.bars.map(([t, close, low, high]) => ({
      time: t,
      close,
      low,
      high,
    }));
    range = db.range;
  } else if (btc) {
    bars = (await bitcoinData(true)).bars;
    source = "Coinbase";
  } else source = "diário";
  return {
    asset,
    btc,
    time,
    quote: raw.current,
    rawStale: !!raw.stale,
    points,
    dailyStale:
      !!series.stale ||
      !points.length ||
      time - Date.parse(points.at(-1)!.date) > 7 * 24 * hour,
    data,
    db,
    bars,
    range,
    source,
  };
}

/** Horas de mercado, avisos e modelo v6 para um prazo em minutos. */
export function runModel(ctx: Context, minutes: number) {
  const { btc, time, quote: q } = ctx;
  const active = btc ? minutes / 60 : tradingHours(time, minutes);
  // Só defasagem da cotação; a sessão do ouro é tratada pelas horas de mercado.
  const stale = ctx.rawStale
    ? "Cotação desatualizada"
    : warning(q, time, 0, true);
  const reason =
    stale || (active ? "" : "Mercado fechado durante todo o prazo");
  const session = !btc && active ? warning(q, time, minutes) : "";
  const daily = ctx.dailyStale
    ? []
    : ctx.points.map((p) => ({
        time: btc
          ? Date.parse(p.date + "T00:00Z") + 24 * hour
          : Date.parse(p.date + "T11:00Z"),
        value: p.value,
      }));
  const factors = (ctx.db?.factors ?? {}) as Factors;
  const m = model({
    asset: ctx.asset,
    start: q.price,
    now: time,
    minutes,
    active,
    bars: stale ? [] : ctx.bars,
    range: ctx.range,
    daily,
    hoursBetween: btc
      ? (a, b) => (b - a) / hour
      : (a, b) => tradingHours(a, (b - a) / 60000),
    hourOf: nyHour,
    data: ctx.data,
    factors,
    profile: ctx.db?.profile,
    profileDays: ctx.db?.days,
  });
  return { m, active, stale, reason, session, factors };
}

/** Entradas gravadas: as velas ficam no banco, só o intervalo é registrado. */
export function inputsOf(ctx: Context, factors: Factors) {
  return {
    data: ctx.data,
    points: ctx.points,
    factors,
    bars: ctx.bars.length
      ? {
          from: ctx.bars[0].time,
          to: ctx.bars.at(-1)!.time,
          count: ctx.bars.length,
          source: ctx.source,
        }
      : null,
    stale: ctx.dailyStale,
  };
}
