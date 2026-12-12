/**
 * Backtest do Auto (30 min) com velas de 1 minuto de BTC.
 * Uso: npm run backtest -- velas.csv [DVOL] [horizonte_min]
 * Cada linha (ou item separado por ";"): tempo,fechamento,mínima,máxima
 * (tempo em segundos ou ms, instante de fechamento da vela). Exporte do
 * Supabase com:
 *   select extract(epoch from observed_at)::bigint, price, lo, hi
 *   from terminal_btc order by observed_at;
 */
import { readFileSync } from "node:fs";
import { normCdf } from "../lib/quant/stats";
import { distribution, model } from "../lib/quant/model";
import { aggregate, type Bar } from "../lib/quant/vol";

const [file, dvolArg, horizonArg] = process.argv.slice(2);
if (!file) {
  console.error("Informe o arquivo de velas.");
  process.exit(1);
}
const H = 3600000;
const minutes = Number(horizonArg || 30);
const bars: Bar[] = readFileSync(file, "utf8")
  .split(/[;\n]/)
  .map((l) => l.trim().split(","))
  .filter((c) => c.length >= 4 && Number.isFinite(Number(c[0])))
  .map(([t, close, low, high]) => {
    const n = Number(t);
    return {
      time: n < 1e12 ? n * 1000 : n,
      close: +close,
      low: +low,
      high: +high,
    };
  })
  .sort((a, b) => a.time - b.time);

/** Modelo v5: variância igual dos retornos de 5 min + tendência de momentum. */
function legacy(history: Bar[], now: number) {
  const closes = aggregate(history).map((c) => ({ t: c.time, p: c.close }));
  const r: number[] = [];
  for (let i = closes.length - 1; i > 0 && r.length < 96; i--)
    r.push(Math.log(closes[i].p / closes[i - 1].p) * Math.sqrt(12));
  if (r.length < 36 || now - closes.at(-1)!.t > 390000) return null;
  const mean = r.reduce((a, b) => a + b, 0) / r.length;
  const v = r.reduce((a, b) => a + (b - mean) ** 2, 0) / (r.length - 1);
  const drift =
    (r.slice(0, 24).reduce((a, b) => a + b, 0) * Math.sqrt(12)) /
    (Math.min(24, r.length) + 96);
  const h = minutes / 60;
  const s = Math.sqrt(v * h);
  return { s, m: drift * h - (s * s) / 2, nu: 1e9 };
}

type Row = {
  pit: number;
  z: number;
  inside: number;
  won: boolean;
  logS: number;
};
const rows: Record<string, Row[]> = { v5: [], v6: [] };
for (let i = 0; i < bars.length; i++) {
  const now = bars[i].time;
  const endIdx = bars.findIndex((b) => b.time >= now + minutes * 60000);
  if (endIdx < 0) break;
  if (bars[endIdx].time !== now + minutes * 60000) continue;
  const history = bars.slice(Math.max(0, i - 1560), i + 1);
  const start = bars[i].close,
    end = bars[endIdx].close;
  const v6 = model({
    asset: "BTCUSD",
    start,
    now,
    minutes,
    active: minutes / 60,
    bars: history,
    range: true,
    daily: [],
    hoursBetween: (a, b) => (b - a) / H,
    hourOf: (t) => new Date(t).getUTCHours(),
    data: null,
    factors: dvolArg ? { DVOL: { value: Number(dvolArg), time: now } } : {},
  });
  const cases = {
    v5: legacy(history, now),
    v6: v6 && { s: v6.sigma, m: v6.m, nu: v6.nu },
  };
  for (const [name, c] of Object.entries(cases)) {
    if (!c || !v6?.direct) continue;
    const out = distribution(start, null, c.s, c.m, Math.min(c.nu, 200));
    const x = Math.log(end / start);
    const pit = out.q.filter((q) => q < end).length;
    const z = (x - c.m) / c.s;
    rows[name].push({
      pit,
      z,
      inside: out.inside,
      won: end >= out.bandLow && end <= out.bandHigh,
      logS: -0.5 * z * z - Math.log(c.s), // log-verossimilhança normal (comparativa)
    });
  }
}
console.log(
  `Horizonte ${minutes} min · ${bars.length} velas · DVOL ${dvolArg ?? "—"}`,
);
for (const [name, r] of Object.entries(rows)) {
  if (!r.length) continue;
  const n = r.length;
  const mean = (f: (x: Row) => number) => r.reduce((a, x) => a + f(x), 0) / n;
  const zMean = mean((x) => x.z);
  const zSd = Math.sqrt(mean((x) => (x.z - zMean) ** 2));
  const cover = mean((x) => (x.pit >= 2 && x.pit <= 17 ? 1 : 0));
  const pinPred = mean((x) => x.inside),
    pinObs = mean((x) => (x.won ? 1 : 0));
  const brier = mean((x) => (x.inside - (x.won ? 1 : 0)) ** 2);
  const deciles = Array.from(
    { length: 10 },
    (_, k) => r.filter((x) => Math.floor(x.pit / 2) === k).length,
  );
  console.log(
    `\n${name}: ${n} origens (≈${Math.floor(n / minutes)} independentes)\n` +
      `  z: média ${zMean.toFixed(2)} · desvio ${zSd.toFixed(2)} (ideal 0 e 1)\n` +
      `  faixa 10–90%: ${(100 * cover).toFixed(0)}% (ideal 80%)\n` +
      `  faixa ±0,1%: prevista ${(100 * pinPred).toFixed(1)}% · observada ${(100 * pinObs).toFixed(1)}% · Brier ${brier.toFixed(3)}\n` +
      `  log-score médio ${mean((x) => x.logS).toFixed(3)} (maior é melhor)\n` +
      `  PIT por decil: ${deciles.join(" ")}\n` +
      `  P(|z|>2) observado ${(100 * mean((x) => (Math.abs(x.z) > 2 ? 1 : 0))).toFixed(1)}% · normal ${(200 * (1 - normCdf(2))).toFixed(1)}%`,
  );
}
