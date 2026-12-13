import { archive, sniperBoard, viewer } from "../../../lib/archive";
import { ohlc } from "../../../lib/btc";
import { inputsOf, loadContext, runModel } from "../../../lib/engine";
import { readJson } from "../../../lib/request";
import {
  distribution,
  MODEL_VERSION,
  type Asset,
} from "../../../lib/quant/model";
import {
  BARS_AHEAD,
  DEFAULT_COST,
  FRAMES,
  plan,
  resample,
  type Frame,
} from "../../../lib/quant/sniper";
import type { Candle } from "../../../lib/quant/vol";
export const dynamic = "force-dynamic";
// Cálculo pesado: grade de 64 combinações de take/stop com barreira dupla.
export const maxDuration = 30;
function error(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}
/** Placar público do Sniper. */
export async function GET() {
  const rows = await sniperBoard();
  return Array.isArray(rows)
    ? Response.json(rows, {
        headers: { "Cache-Control": "public, max-age=0, s-maxage=10" },
      })
    : error("Sem conexão com o histórico", 503);
}
/** Velas do tempo gráfico: Coinbase para BTC; ouro a partir das amostras do Supabase. */
async function candles(
  asset: Asset,
  frame: Frame,
  oneMinute: { time: number; close: number; high: number; low: number }[],
): Promise<Candle[]> {
  const seconds = FRAMES[frame];
  if (asset === "BTCUSD") {
    try {
      if (frame === "4h") return resample(await ohlc(3600), 14400, 4);
      return await ohlc(seconds as 60 | 300 | 900 | 3600);
    } catch {
      /* cai para as velas do Supabase */
    }
  }
  if (seconds > 900) return [];
  const minute: Candle[] = oneMinute.map((b, i) => ({
    time: b.time,
    open: i ? oneMinute[i - 1].close : b.close,
    close: b.close,
    high: Math.max(b.high, i ? oneMinute[i - 1].close : b.close),
    low: Math.min(b.low, i ? oneMinute[i - 1].close : b.close),
  }));
  return seconds === 60
    ? minute
    : resample(minute, seconds, Math.ceil((seconds / 60) * 0.6));
}
type Scan = {
  frame: Frame;
  decision: string;
  grade: string | null;
  why: string;
  netR: number | null;
  takeFirst: number | null;
};
export async function POST(request: Request) {
  if (
    !request.headers.get("content-type")?.startsWith("application/json") ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    return error("Pedido inválido");
  const input = await readJson(request);
  const asset: Asset = input?.asset;
  const choice: Frame | "melhor" = input?.frame;
  if (!["XAUUSD", "BTCUSD"].includes(asset)) return error("Ativo inválido");
  if (choice !== "melhor" && !Object.hasOwn(FRAMES, choice))
    return error("Tempo gráfico inválido");
  const cost =
    typeof input.cost === "number" && input.cost >= 0 && input.cost <= 0.01
      ? input.cost
      : DEFAULT_COST[asset];
  const ctx = await loadContext(asset);
  if (!ctx) return error("Cotação indisponível. Tente novamente.", 503);
  const start = ctx.quote.price;
  // Avalia um tempo gráfico: modelo v6 no prazo de 15 velas + plano do Sniper.
  async function evaluate(frame: Frame) {
    const minutes = (BARS_AHEAD * FRAMES[frame]) / 60;
    const run = runModel(ctx!, minutes);
    if (!run.m) return null;
    const c = await candles(asset, frame, ctx!.bars);
    if (c.length < 60) return null;
    const p = run.reason
      ? null
      : plan(start, c, run.m.sigma, run.m.drift, cost, run.m.shocks);
    return { frame, minutes, c, p, ...run, m: run.m };
  }
  const frames: Frame[] =
    choice === "melhor"
      ? asset === "BTCUSD"
        ? ["1m", "5m", "15m", "1h", "4h"]
        : ["1m", "5m", "15m"]
      : [choice];
  const runs = (await Promise.all(frames.map(evaluate))).filter(
    (x): x is NonNullable<typeof x> => !!x,
  );
  if (!runs.length)
    return error(
      asset === "XAUUSD"
        ? "Ouro: o Sniper usa as amostras de 1 minuto do Supabase (até 15m) e precisa de pelo menos 60 velas de sessão."
        : "Velas insuficientes neste tempo gráfico. Tente novamente.",
      503,
    );
  const scan: Scan[] = runs.map((x) => ({
    frame: x.frame,
    decision: x.p?.decision ?? "sem entrada",
    grade: x.p?.grade ?? null,
    why: x.p?.why ?? x.reason,
    netR: x.p?.candidate?.netR ?? null,
    takeFirst: x.p?.candidate?.takeFirst ?? null,
  }));
  // Melhor cenário: nota A, depois B, depois C; empate pela expectativa em R.
  const rank = (x: (typeof runs)[number]) =>
    (({ A: 3e6, B: 2e6, C: 1e6 }) as const)[x.p?.grade ?? "C"] *
      (x.p?.take ? 1 : 0) +
    (x.p?.candidate?.netR ?? -1e3);
  const best = runs.reduce((a, b) => (rank(b) > rank(a) ? b : a));
  const { frame, minutes, c, p, m, active, reason, factors } = best;
  const entry = p && p.take && p.stop ? p : null;
  const result = {
    version: MODEL_VERSION,
    asset,
    mode: "sniper" as const,
    time: ctx.time,
    minutes,
    frame,
    tf: frame,
    scanned: choice === "melhor",
    start,
    target: entry ? entry.take : null,
    stop: entry ? entry.stop : null,
    cost,
    decision: p?.decision ?? "sem entrada",
    grade: p?.grade ?? null,
    why: p?.why ?? reason,
    reason,
    hypothetical: !!reason,
    active,
    quote: ctx.quote,
    model: m,
    sigma: m.sigma,
    drift: m.drift,
    plan: p && {
      features: p.features,
      ic: p.ic,
      mu: p.mu,
      evaluated: p.evaluated,
      candidate: p.candidate,
    },
    scan,
    out:
      entry && entry.trade && entry.take
        ? {
            ...distribution(start, entry.take, m.sigma, m.m, m.nu),
            trade: entry.trade,
          }
        : null,
  };
  // Toda operação vai para o checklist Sniper e para o placar, com a nota.
  const saved = entry
    ? await archive(inputsOf(ctx, factors), result, await viewer())
    : false;
  return Response.json(
    {
      ...result,
      saved,
      candles: c
        .slice(-120)
        .map((x) => [x.time, x.open, x.high, x.low, x.close]),
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
