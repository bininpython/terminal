import { DateTime } from "luxon";
import { GET as market } from "../cotacao/route";
import { GET as daily } from "../ouro/route";
import { reports } from "../../../lib/data";
import { archive, draft, viewer, market as stored } from "../../../lib/archive";
import {
  horizon,
  hour,
  tradingHours,
  warning,
  type Quote,
  type RequestMode,
} from "../../../lib/forecast";
import {
  distribution,
  model,
  MODEL_VERSION,
  type Asset,
} from "../../../lib/quant/model";
import type { Bar } from "../../../lib/quant/vol";
import type { Factors } from "../../../lib/quant/rates";
import { bitcoinData } from "../../../lib/btc";
import { GET as btcPrice } from "../btc/route";
import type { Point } from "../../../lib/gold";
export const dynamic = "force-dynamic";
function error(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}
function valid(x: unknown): x is number {
  return (
    typeof x === "number" && Number.isFinite(x) && x >= 0.01 && x <= 1000000
  );
}
/** Lê o corpo com limite real de bytes (o cabeçalho pode faltar). */
async function body(request: Request, limit = 512) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return null;
  }
}
const nyHour = (t: number) =>
  DateTime.fromMillis(t, { zone: "America/New_York" }).hour;
export async function POST(request: Request) {
  if (
    !request.headers.get("content-type")?.startsWith("application/json") ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    return error("Pedido inválido");
  const input = await body(request);
  if (!input || typeof input !== "object") return error("Dados inválidos");
  const mode: RequestMode = input.mode;
  let minutes: number;
  try {
    minutes = horizon(mode, input.n, input.unit);
  } catch {
    return error("Use um prazo inteiro entre 1 minuto e 365 dias.");
  }
  const auto = mode === "auto";
  const asset: Asset = input.asset ?? "XAUUSD";
  if (!["XAUUSD", "BTCUSD"].includes(asset)) return error("Ativo inválido");
  const btc = asset === "BTCUSD";
  if (!auto && !valid(input.target)) return error("Informe um alvo positivo.");
  const [raw, series, data, db] = await Promise.all([
    (btc ? btcPrice() : market()).then((r) => r.json()),
    btc ? bitcoinData(false) : daily().then((r) => r.json()),
    reports(),
    stored(asset),
  ]);
  const time = Date.now();
  const q: Quote | undefined = raw.current;
  if (!q) return error("Cotação indisponível. Tente novamente.", 503);
  const start: number = q.price;
  if (!auto && Math.abs(input.target - start) < 0.000001)
    return error("O alvo precisa ser diferente do preço inicial.");
  const active = btc ? minutes / 60 : tradingHours(time, minutes);
  // Só defasagem da cotação; a sessão do ouro é tratada pelas horas de mercado.
  const stale = raw.stale ? "Cotação desatualizada" : warning(q, time, 0, true);
  // Só é hipótese sem cotação válida ou sem nenhuma hora de mercado no prazo.
  const reason =
    stale || (active ? "" : "Mercado fechado durante todo o prazo");
  const session = !btc && active ? warning(q, time, minutes) : "";
  const points: Point[] = series.points || [];
  const dailyStale =
    series.stale ||
    !points.length ||
    time - Date.parse(points.at(-1)!.date) > 7 * 24 * hour;
  // Observação diária: ouro no fixing do NBP (~11h UTC); BTC no fechamento UTC.
  const dailySeries = dailyStale
    ? []
    : points.map((p) => ({
        time: btc
          ? Date.parse(p.date + "T00:00Z") + 24 * hour
          : Date.parse(p.date + "T11:00Z"),
        value: p.value,
      }));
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
  const factors = (db?.factors ?? {}) as Factors;
  const m = model({
    asset,
    start,
    now: time,
    minutes,
    active,
    bars: stale ? [] : bars,
    range,
    daily: dailySeries,
    hoursBetween: btc
      ? (a, b) => (b - a) / hour
      : (a, b) => tradingHours(a, (b - a) / 60000),
    hourOf: nyHour,
    data,
    factors,
    profile: db?.profile,
    profileDays: db?.days,
  });
  if (!m)
    return error(
      "Histórico recente insuficiente para estimar a volatilidade.",
      503,
    );
  const target: number | null = auto ? null : input.target;
  const out = distribution(start, target, m.sigma, m.m, m.nu);
  const result = {
    version: MODEL_VERSION,
    asset,
    mode,
    time,
    minutes,
    start,
    target,
    quote: q,
    reason,
    session,
    hypothetical: !!reason,
    active,
    model: m,
    sigma: m.sigma,
    drift: m.drift,
    out,
    history: m.direct ? source : "diário",
  };
  // As velas ficam no banco; as entradas guardam só o intervalo usado.
  const inputs = {
    data,
    points,
    factors,
    bars: bars.length
      ? {
          from: bars[0].time,
          to: bars.at(-1)!.time,
          count: bars.length,
          source,
        }
      : null,
    stale: !!dailyStale,
  };
  const id = await viewer();
  const saved = auto && (await archive(inputs, result, id));
  const draftId = auto ? null : await draft(inputs, result, id);
  return Response.json(
    { ...result, saved, draftId },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
