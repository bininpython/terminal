import type { Reports } from "../types";
import { NORMAL_NU, normPpf, unitT } from "./stats";
import {
  aggregate,
  dailyReturns,
  impliedHourVar,
  pooledHourVar,
  realized,
  seasonal,
  termVar,
  varianceRatio,
  HOUR,
  type Bar,
} from "./vol";
import { jumpVariances, pastEvents, upcoming, type Shock } from "./events";
import { carry, fresh, type Factors } from "./rates";

export type Asset = "XAUUSD" | "BTCUSD";
export const MODEL_VERSION = 6;
/** Probabilidades dos quantis gravados em cada projeção (5% a 95%). */
export const QUANTILES = Array.from({ length: 19 }, (_, i) => (i + 1) / 20);

/**
 * Distribuição do preço final e probabilidade de toque.
 * X = ln(S_T/S_0) = m + s·T_ν, com T_ν t de Student de variância unitária.
 * O toque usa a ponte browniana condicionada ao ponto final:
 * P(toque | X) = exp(−2b(b − x)/s²) para x abaixo da barreira b, integrada
 * numericamente (Simpson) sobre a densidade de X. Sem Monte Carlo.
 */
export function distribution(
  start: number,
  target: number | null,
  s: number,
  m: number,
  nu = NORMAL_NU,
) {
  if (
    ![start, target ?? start, s].every((n) => Number.isFinite(n) && n > 0) ||
    !Number.isFinite(m) ||
    !(nu > 2)
  )
    throw Error("Parâmetros inválidos");
  if (target === start) throw Error("Parâmetros inválidos");
  const T = unitT(nu);
  const price = (z: number) => start * Math.exp(m + s * z);
  const median = price(0);
  const goal = target ?? Number(median.toFixed(2));
  const dir = goal >= start ? 1 : -1;
  const b = Math.abs(Math.log(goal / start));
  // w = dir·Z tem a mesma distribuição (simétrica); deslocamento orientado = dir·m + s·w.
  const wb = (b - dir * m) / s;
  const finish = 1 - T.cdf(wb);
  let touch = 1;
  if (b > 0) {
    const L = 40,
      n = 4000,
      lo = wb - L,
      dx = (wb - lo) / n;
    let acc = 0;
    for (let i = 0; i <= n; i++) {
      const w = lo + i * dx;
      const x = dir * m + s * w;
      const g = Math.exp((-2 * b * (b - x)) / (s * s));
      const coef = i === 0 || i === n ? 1 : i % 2 ? 4 : 2;
      acc += coef * T.pdf(w) * g;
    }
    touch = Math.min(1, finish + (acc * dx) / 3);
  }
  const bandLow = Math.floor(median * 0.999 * 100) / 100,
    bandHigh = Math.ceil(median * 1.001 * 100) / 100;
  const z = (p: number) => (Math.log(p / start) - m) / s;
  const up = 1 - T.cdf(z(start));
  const q = QUANTILES.map((p) =>
    Number(price(nu >= NORMAL_NU ? normPpf(p) : T.ppf(p)).toFixed(2)),
  );
  return {
    up,
    down: 1 - up,
    bandLow,
    bandHigh,
    inside: Math.max(0, T.cdf(z(bandHigh)) - T.cdf(z(bandLow))),
    goal,
    touch,
    finish,
    low: q[1],
    median,
    high: q[17],
    q,
    nu,
  };
}
export type Outcome = ReturnType<typeof distribution>;

export type ModelInput = {
  asset: Asset;
  start: number;
  now: number;
  minutes: number;
  /** Horas de mercado no horizonte (ouro: sessão; BTC: corridas). */
  active: number;
  /** Velas de 1 minuto recentes (Supabase ou fallback). */
  bars: Bar[];
  /** As velas têm máxima e mínima reais? */
  range: boolean;
  /** Série diária com instante de referência de cada observação. */
  daily: { time: number; value: number }[];
  hoursBetween: (a: number, b: number) => number;
  hourOf: (t: number) => number;
  data: Reports | null;
  factors: Factors;
  profile?: { hour: number; v: number; n: number }[];
  profileDays?: number;
};

const ANNUAL_HOURS = { XAUUSD: 5900, BTCUSD: 8760 };
const IMPLIED = { XAUUSD: "GVZ", BTCUSD: "DVOL" } as const;

/**
 * Motor quantitativo v6. Combina:
 * 1. volatilidade realizada recente (EWMA de Garman-Klass em velas de 5 min);
 * 2. âncora de longo prazo: implícita (GVZ/DVOL, sem prêmio de risco) e
 *    realizada diária normalizada por horas negociáveis;
 * 3. estrutura a termo com reversão à média e sazonalidade intradiária;
 * 4. saltos agendados (FOMC, CPI, emprego, PCE, PPI, PIB) calibrados pelos dados;
 * 5. caudas grossas (t de Student cuja curtose decai com o horizonte);
 * 6. tendência igual ao custo de carregamento (SOFR/EFFR), sem momentum.
 */
export function model(input: ModelInput) {
  const { asset, now, minutes, factors } = input;
  const h = input.active > 0 ? input.active : minutes / 60;
  const candles = aggregate(input.bars);
  let short = realized(candles, input.range, 12);
  if (short && now - short.last > 15 * 60000) short = null;
  const returns = dailyReturns(input.daily, input.hoursBetween);
  const longRun = pooledHourVar(returns);
  const iv = fresh(factors[IMPLIED[asset]], now, asset === "BTCUSD" ? 3 : 5);
  const implied = iv ? impliedHourVar(iv.value, ANNUAL_HOURS[asset]) : null;
  const anchor =
    implied && longRun
      ? 0.6 * implied + 0.4 * longRun
      : (implied ?? longRun ?? short?.hourVar ?? null);
  if (!anchor || !(anchor > 0)) return null;
  const shortVar = short?.hourVar ?? anchor;
  const season = short
    ? seasonal(input.profile, input.profileDays ?? 0, input.hourOf, now, h)
    : 1;
  // Reversão intradiária: só para horizontes de até 2 h, em passos de 5 min.
  const steps = Math.round(h * 12);
  const vr =
    short && steps >= 2 && h <= 2
      ? varianceRatio(candles.slice(-312), steps)
      : { ratio: 1, raw: 1, n: 0 };
  const perHour = termVar(shortVar * vr.ratio, anchor, h) * season;
  const diffusionVar = perHour * h;
  const jumps = jumpVariances(
    asset,
    returns,
    pastEvents(input.data, now),
    longRun,
  );
  const shocks: Shock[] = upcoming(
    input.data,
    now,
    now + minutes * 60000,
    jumps,
  );
  const eventVar = shocks.reduce((a, e) => a + e.sd * e.sd, 0);
  const sigma = Math.sqrt(diffusionVar + eventVar);
  // Curtose: encolhida para 3 e decaindo com √(passos de 5 min) do horizonte.
  const n = short ? Math.max(0, short.n - 12) : 0;
  const k5 = Math.min(30, Math.max(0, short?.kurtosis ?? 3));
  const k = (n * k5 + 300 * 3) / (n + 300);
  const kh = k / Math.sqrt(Math.max(1, h * 12));
  const nu =
    kh > 0.03 ? Math.min(NORMAL_NU, Math.max(4.5, 4 + 6 / kh)) : NORMAL_NU;
  const c = carry(factors, now);
  const drift = (c.rate * (minutes / 60)) / 8760;
  return {
    sigma,
    m: drift - (sigma * sigma) / 2,
    drift,
    nu,
    direct: !!short,
    estimator: short?.estimator ?? "diário",
    count: short ? short.n : returns.length,
    perHour,
    shortVar,
    longRunVar: longRun,
    impliedVar: implied,
    implied: iv
      ? { name: IMPLIED[asset], level: iv.value, pct: iv.pct ?? null }
      : null,
    anchorVar: anchor,
    seasonal: season,
    varianceRatio: vr.ratio,
    diffusionVar,
    eventVar,
    shocks,
    kurtosis: k,
    carry: c,
    hours: h,
  };
}
export type Model = NonNullable<ReturnType<typeof model>>;

/** Atalho para a forma antiga (normal, tendência já sem a correção −σ²/2). */
export function simulate(
  start: number,
  target: number | null,
  sigma: number,
  drift = 0,
) {
  return distribution(start, target, sigma, drift - (sigma * sigma) / 2);
}
export { HOUR };
