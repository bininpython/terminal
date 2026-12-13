/**
 * Modo Sniper: decide compra, venda ou "sem entrada" num tempo gráfico e
 * escolhe take e stop.
 *
 * 1. Sinal: momentum (t-estatística do retorno de 12 velas), reversão
 *    (desvio do preço à EMA de 20, padronizado pelo próprio histórico) e
 *    regime pela razão de variâncias: tendência pesa mais quando VR > 1 e
 *    reversão quando VR < 1.
 * 2. Força do sinal aprendida no próprio histórico: correlação (IC) entre o
 *    sinal e o retorno das 15 velas seguintes, encolhida para zero conforme o
 *    número de janelas independentes. Sem evidência, IC ≈ 0 e não há entrada.
 * 3. Tendência projetada μ = IC · sinal · σ do prazo (modelo v6), mais juros.
 * 4. Otimização: compra e venda × grade de take e stop (múltiplos de σ) com a barreira
 *    dupla sem prazo (a operação só termina no take ou no stop), maximizando a expectativa líquida de custos por unidade de risco,
 *    com chance de take de pelo menos 45% e ganho/perda entre 1:2 e 3:1.
 *    Sempre devolve a melhor operação.
 * 5. Nota: A (expectativa positiva), B (positiva com FOMC/CPI/emprego no prazo)
 *    ou C (sinal fraco: expectativa ≤ 0 após custos).
 */
import { openTrade, type Trade } from "./barrier";
import { varianceRatio, type Candle } from "./vol";
import type { Shock } from "./events";

export const FRAMES = {
  "1m": 60,
  "5m": 300,
  "15m": 900,
  "1h": 3600,
  "4h": 14400,
} as const;
export type Frame = keyof typeof FRAMES;
/** Velas de prazo por operação. */
export const BARS_AHEAD = 15;
/** Custo estimado de ida e volta (fração do preço). */
export const DEFAULT_COST = { XAUUSD: 0.0001, BTCUSD: 0.0004 };

const MOM = 12,
  EMA = 20,
  WARM = 40,
  IC_PRIOR_WEIGHT = 50;

/** Agrega velas em blocos de `seconds`, só blocos completos e consecutivos. */
export function resample(c: Candle[], seconds: number, min = 1): Candle[] {
  const step = seconds * 1000;
  const groups = new Map<number, Candle[]>();
  for (const x of c) {
    const end = Math.ceil(x.time / step) * step;
    groups.set(end, [...(groups.get(end) || []), x]);
  }
  return [...groups.entries()]
    .filter(([, g]) => g.length >= min)
    .sort((a, b) => a[0] - b[0])
    .map(([end, g]) => ({
      time: end,
      open: g[0].open,
      close: g.at(-1)!.close,
      high: Math.max(...g.map((x) => x.high)),
      low: Math.min(...g.map((x) => x.low)),
    }));
}

type Features = {
  mom: number;
  rev: number;
  vr: number;
  tau: number;
  score: number;
};
function ema(xs: number[], n: number) {
  const k = 2 / (n + 1);
  const out: number[] = [];
  let e = xs[0];
  for (const x of xs) {
    e = k * x + (1 - k) * e;
    out.push(e);
  }
  return out;
}
/** Sinal em cada vela a partir de WARM (sem olhar o futuro). */
export function signals(c: Candle[]): (Features | null)[] {
  const close = c.map((x) => x.close);
  const r = close.map((p, i) => (i ? Math.log(p / close[i - 1]) : 0));
  const e = ema(close, EMA);
  const dev = close.map((p, i) => Math.log(p / e[i]));
  const vr = varianceRatio(c.slice(1), 4).ratio;
  const tau = Math.min(0.85, Math.max(0.15, 0.5 + 2.5 * (vr - 1)));
  return c.map((_, i) => {
    if (i < WARM) return null;
    const win = r.slice(i - WARM + 1, i + 1);
    const sd = Math.sqrt(win.reduce((a, x) => a + x * x, 0) / win.length);
    const devs = dev.slice(i - WARM + 1, i + 1);
    const dsd = Math.sqrt(devs.reduce((a, x) => a + x * x, 0) / devs.length);
    if (!(sd > 0) || !(dsd > 0)) return null;
    const mom =
      r.slice(i - MOM + 1, i + 1).reduce((a, x) => a + x, 0) /
      (sd * Math.sqrt(MOM));
    const rev = dev[i] / dsd;
    const score = Math.max(-3, Math.min(3, tau * mom - (1 - tau) * rev));
    return { mom, rev, vr, tau, score };
  });
}

/**
 * IC: correlação entre o sinal e o retorno das próximas `ahead` velas,
 * padronizado pela volatilidade recente. Encolhida para zero com peso de
 * 50 janelas independentes.
 */
export function learnIC(
  c: Candle[],
  feats: (Features | null)[],
  ahead = BARS_AHEAD,
) {
  const xs: number[] = [],
    ys: number[] = [];
  for (let i = 0; i + ahead < c.length; i++) {
    const f = feats[i];
    if (!f) continue;
    xs.push(f.score);
    ys.push(Math.log(c[i + ahead].close / c[i].close));
  }
  const n = xs.length;
  if (n < 30) return { ic: 0, raw: 0, n, independent: 0 };
  const mx = xs.reduce((a, b) => a + b, 0) / n,
    my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0,
    sxx = 0,
    syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  const raw = sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
  const independent = n / ahead;
  const ic = (raw * independent) / (independent + IC_PRIOR_WEIGHT);
  return { ic, raw, n, independent };
}

export type Grade = "A" | "B" | "C";
export type Plan = {
  decision: "compra" | "venda" | "sem entrada";
  grade: Grade | null;
  why: string;
  take: number | null;
  stop: number | null;
  trade: (Trade & { hours: number }) | null;
  /** Melhor candidato avaliado, mesmo quando a decisão é não entrar. */
  candidate: (Trade & { net: number; netR: number }) | null;
  features: Features | null;
  ic: ReturnType<typeof learnIC>;
  mu: number;
  cost: number;
  evaluated: number;
};

/**
 * Busca o melhor take/stop. `s` e `carry` vêm do modelo v6 para o prazo.
 */
export function plan(
  start: number,
  c: Candle[],
  s: number,
  carry: number,
  cost: number,
  shocks: Shock[],
  /** Horas de mercado que correspondem a σ (escala de 15 velas). */
  hours = 1,
): Plan {
  const feats = signals(c);
  const f = feats.at(-1) ?? null;
  const ic = learnIC(c, feats);
  const base = { features: f, ic, cost, take: null, stop: null, trade: null };
  if (!f)
    return {
      ...base,
      decision: "sem entrada",
      grade: null,
      why: "Velas insuficientes para o sinal",
      candidate: null,
      mu: 0,
      evaluated: 0,
    };
  // Tendência projetada para o prazo (log): sinal × IC × σ, mais juros.
  const mu = ic.ic * f.score * s + carry;
  const m = mu - (s * s) / 2;
  const mults = [0.25, 0.4, 0.6, 0.8, 1, 1.25, 1.6, 2];
  let best: (Trade & { net: number; netR: number }) | null = null,
    evaluated = 0,
    side = 1;
  // Todos os cenários: compra e venda × 8 takes × 8 stops. Em empate (sinal
  // sem força), prevalece o lado indicado pelo sinal.
  const prefer = f.score >= 0 ? 1 : -1;
  for (const dir of [1, -1])
    for (const tk of mults)
      for (const st of mults) {
        const take = start * Math.exp(dir * tk * s),
          stop = start * Math.exp(-dir * st * s);
        const t = openTrade(start, take, stop, s, m, hours);
        evaluated++;
        const net = t.expected - cost * start;
        const netR = net / t.loss;
        // Evita armadilhas: take minúsculo com stop enorme (ou o inverso).
        if (t.takeFirst < 0.45 || t.reward < 0.5 || t.reward > 3) continue;
        const better =
          !best ||
          netR > best.netR + 1e-6 ||
          (Math.abs(netR - best.netR) <= 1e-6 &&
            dir === prefer &&
            side !== prefer);
        if (better) {
          best = { ...t, net, netR };
          side = dir;
        }
      }
  if (!best)
    return {
      ...base,
      decision: "sem entrada",
      grade: null,
      why: "Nenhuma combinação com chance de take de pelo menos 45%",
      candidate: null,
      mu,
      evaluated,
    };
  const event = shocks.find((e) => ["FOMC", "CPI", "Emprego"].includes(e.kind));
  // Nota: A = expectativa positiva; B = positiva com evento no prazo; C = sinal fraco.
  const grade: Grade = best.net > 0 ? (event ? "B" : "A") : "C";
  const why =
    grade === "A"
      ? "Expectativa positiva após custos"
      : grade === "B"
        ? "Expectativa positiva, mas " + event!.kind + " dentro do prazo"
        : Math.abs(ic.ic) < 0.01
          ? "Sinal fraco: sem força comprovada no histórico recente"
          : "Sinal fraco: expectativa não cobre o custo";
  const take = Number(best.take.toFixed(2)),
    stop = Number(best.stop.toFixed(2));
  const final = openTrade(start, take, stop, s, m, hours);
  return {
    ...base,
    decision: side > 0 ? "compra" : "venda",
    grade,
    why,
    take,
    stop,
    trade: final,
    candidate: best,
    mu,
    evaluated,
  };
}
