import { excessKurtosis } from "./stats";

export const HOUR = 3600000;
/** Vela de 1 minuto. `time` é o instante de fechamento (ms). */
export type Bar = { time: number; close: number; high: number; low: number };
export type Candle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
};

/**
 * Agrega velas de 1 minuto em velas de `step` ms. A abertura é o fechamento
 * da vela anterior, então só entram blocos consecutivos. Exige `min` amostras
 * por bloco para evitar variâncias calculadas sobre lacunas.
 */
export function aggregate(bars: Bar[], step = 300000, min = 3): Candle[] {
  const buckets = new Map<number, Bar[]>();
  for (const b of bars) {
    if (![b.close, b.high, b.low].every((x) => Number.isFinite(x) && x > 0))
      continue;
    const end = Math.ceil(b.time / step) * step;
    const list = buckets.get(end) || [];
    list.push(b);
    buckets.set(end, list);
  }
  const ends = [...buckets.keys()].sort((a, b) => a - b);
  const out: Candle[] = [];
  for (let i = 1; i < ends.length; i++) {
    const prev = buckets.get(ends[i - 1])!,
      cur = buckets.get(ends[i])!;
    if (ends[i] - ends[i - 1] !== step || cur.length < min || !prev.length)
      continue;
    cur.sort((a, b) => a.time - b.time);
    const open = prev.reduce((a, b) => (b.time > a.time ? b : a)).close;
    out.push({
      time: ends[i],
      open,
      close: cur.at(-1)!.close,
      high: Math.max(open, ...cur.map((b) => b.high)),
      low: Math.min(open, ...cur.map((b) => b.low)),
    });
  }
  return out;
}

export type Realized = {
  /** Variância por hora prevista para o próximo intervalo (EWMA). */
  hourVar: number;
  /** Número de velas usadas. */
  n: number;
  /** Curtose em excesso dos retornos padronizados pela EWMA anterior. */
  kurtosis: number;
  last: number;
  estimator: "Garman-Klass" | "fechamento";
};

/**
 * Volatilidade realizada recente. Com máxima e mínima confiáveis usa o
 * estimador de Garman-Klass por vela (≈ 7x mais eficiente que o fechamento);
 * sem elas, retorno ao quadrado. A média é exponencial com meia-vida em velas.
 */
export function realized(
  candles: Candle[],
  range: boolean,
  halfLife = 24,
  step = 300000,
): Realized | null {
  if (candles.length < 36) return null;
  const k = 2 * Math.LN2 - 1;
  const parts = candles.map((c) => {
    const r = Math.log(c.close / c.open);
    const hl = Math.log(c.high / c.low);
    const v = range ? Math.max(0.5 * hl * hl - k * r * r, 0.25 * r * r) : r * r;
    return { r, v };
  });
  const lambda = Math.pow(0.5, 1 / halfLife);
  // Média exponencial com correção de viés (pesos normalizados), sem semente.
  let num = 0,
    den = 0;
  const z: number[] = [];
  for (const p of parts) {
    if (den >= 12 && num > 0) z.push(p.r / Math.sqrt(num / den));
    num = lambda * num + p.v;
    den = lambda * den + 1;
  }
  const s = num / den;
  if (!(s > 0)) return null;
  return {
    hourVar: s * (HOUR / step),
    n: candles.length,
    kurtosis: z.length >= 24 ? excessKurtosis(z) : 3,
    last: candles.at(-1)!.time,
    estimator: range ? "Garman-Klass" : "fechamento",
  };
}

export type DailyReturn = {
  from: number;
  to: number;
  r: number;
  hours: number;
};
/**
 * Retornos diários normalizados pelas horas negociáveis entre observações.
 * Assim, a variação de sexta para segunda não é tratada como um dia comum.
 */
export function dailyReturns(
  points: { time: number; value: number }[],
  hoursBetween: (a: number, b: number) => number,
  limit = 120,
): DailyReturn[] {
  const out: DailyReturn[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    const hours = hoursBetween(a.time, b.time);
    if (hours > 0 && a.value > 0 && b.value > 0)
      out.push({
        from: a.time,
        to: b.time,
        r: Math.log(b.value / a.value),
        hours,
      });
  }
  return out.slice(-limit);
}
/** Variância por hora agrupada: Σr² / Σhoras. */
export function pooledHourVar(rs: DailyReturn[]) {
  if (rs.length < 40) return null;
  const hours = rs.reduce((s, x) => s + x.hours, 0);
  const sq = rs.reduce((s, x) => s + x.r * x.r, 0);
  return hours > 0 && sq > 0 ? sq / hours : null;
}

/**
 * Converte um índice de volatilidade implícita anualizado (VIX, GVZ, DVOL)
 * em variância por hora negociável. Os índices usam ano corrido de 365 dias;
 * o ouro negocia ~5.900 h/ano e o BTC 8.760 h/ano. O fator 0,8 desconta o
 * prêmio de risco de variância (implícita costuma superar a realizada).
 */
export const VRP = 0.8;
export function impliedHourVar(level: number, annualHours: number) {
  return ((level / 100) ** 2 * VRP) / annualHours;
}

/**
 * Estrutura a termo com reversão à média (como num GARCH(1,1)): a variância
 * média esperada ao longo de h horas parte do nível de curto prazo e converge
 * para a âncora de longo prazo com meia-vida `halfLife` horas.
 */
export function termVar(
  short: number,
  anchor: number,
  h: number,
  halfLife = 12,
) {
  if (h <= 0) return short;
  const kappa = Math.LN2 / halfLife;
  const w = (1 - Math.exp(-kappa * h)) / (kappa * h);
  return anchor + (short - anchor) * w;
}

/**
 * Sazonalidade intradiária: variância relativa por hora de Nova York (média 1),
 * encolhida para 1 conforme os dias observados. Retorna o multiplicador
 * entre a média do perfil no horizonte e no período de estimação recente.
 */
export function seasonal(
  profile: { hour: number; v: number; n: number }[] | undefined,
  days: number,
  hourOf: (t: number) => number,
  now: number,
  hours: number,
  lookback = 4,
) {
  if (!profile?.length || days < 3 || hours > 24) return 1;
  const raw = new Array(24).fill(0),
    used = new Array(24).fill(false);
  for (const p of profile)
    if (p.n >= 20 && p.v > 0 && p.hour >= 0 && p.hour < 24) {
      raw[p.hour] = p.v;
      used[p.hour] = true;
    }
  const known = raw.filter((_, i) => used[i]);
  if (known.length < 12) return 1;
  const avg = known.reduce((a, b) => a + b, 0) / known.length;
  const rel = raw.map((v, i) => (used[i] ? v / avg : 1));
  const mean = (from: number, to: number) => {
    let s = 0,
      n = 0;
    for (let t = from; t < to; t += 300000) {
      s += rel[hourOf(t)];
      n++;
    }
    return n ? s / n : 1;
  };
  const ratio =
    mean(now, now + Math.max(hours, 1 / 12) * HOUR) /
    mean(now - lookback * HOUR, now);
  const w = days / (days + 10);
  return Math.min(3, Math.max(1 / 3, 1 + w * (ratio - 1)));
}

/**
 * Razão de variâncias de Lo-MacKinlay (retornos sobrepostos): VR(k) =
 * Var(r_t + … + r_{t+k−1}) / (k·Var(r_t)). Abaixo de 1 indica reversão
 * intradiária (microestrutura); acima, persistência. Encolhida para 1
 * conforme o número de observações e limitada a [0,5; 1,5].
 */
export function varianceRatio(candles: Candle[], k: number) {
  const r = candles.map((c) => Math.log(c.close / c.open));
  const n = r.length;
  if (k < 2 || n < 4 * k) return { ratio: 1, raw: 1, n };
  const mu = r.reduce((a, b) => a + b, 0) / n;
  const v1 = r.reduce((a, x) => a + (x - mu) ** 2, 0) / (n - 1);
  let sum = r.slice(0, k).reduce((a, b) => a + b, 0),
    vk = 0,
    m = 0;
  for (let i = k; ; i++) {
    vk += (sum - k * mu) ** 2;
    m++;
    if (i >= n) break;
    sum += r[i] - r[i - k];
  }
  vk /= m;
  const raw = v1 > 0 ? vk / (k * v1) : 1;
  const w = n / k / (n / k + 30);
  return { ratio: Math.min(1.5, Math.max(0.5, 1 + w * (raw - 1))), raw, n };
}
