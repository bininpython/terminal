import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normCdf,
  normPpf,
  tCdf,
  unitT,
  excessKurtosis,
  NORMAL_NU,
} from "../lib/quant/stats";
import {
  aggregate,
  realized,
  termVar,
  impliedHourVar,
  dailyReturns,
  pooledHourVar,
  seasonal,
  type Bar,
} from "../lib/quant/vol";
import { jumpVariances, upcoming, fomc, priors } from "../lib/quant/events";
import { carry, macro } from "../lib/quant/rates";
import { distribution, model, QUANTILES } from "../lib/quant/model";
import { tradingHours } from "../lib/forecast";
import type { Reports } from "../lib/types";

const H = 3600000;
function rng(seed = 7) {
  let s = seed;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) + 0.5) / 4294967296;
  };
}
/** Trajetória browniana em segundos, agregada em velas de 1 minuto. */
function gbm(n: number, hourSigma: number, end: number, seed = 7) {
  const r = rng(seed);
  const perSec = hourSigma / Math.sqrt(3600);
  let p = 48000;
  const bars: Bar[] = [];
  for (let i = 0; i < n; i++) {
    let hi = p,
      lo = p;
    for (let k = 0; k < 60; k++) {
      const z = Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r());
      p *= Math.exp(perSec * z);
      hi = Math.max(hi, p);
      lo = Math.min(lo, p);
    }
    bars.push({ time: end - (n - 1 - i) * 60000, close: p, high: hi, low: lo });
  }
  return bars;
}

test("normal e t de Student: valores de referência", () => {
  assert.ok(Math.abs(normCdf(1.959964) - 0.975) < 1e-6);
  for (const p of [0.001, 0.05, 0.3, 0.5, 0.9, 0.999])
    assert.ok(Math.abs(normCdf(normPpf(p)) - p) < 1e-9);
  assert.ok(Math.abs(tCdf(2.015048, 5) - 0.95) < 1e-5);
  assert.ok(Math.abs(tCdf(-2.570582, 5) - 0.025) < 1e-5);
  // t reescalada tem variância 1: ∫ z² f(z) dz.
  const T = unitT(5);
  let v = 0;
  for (let z = -200; z <= 200; z += 0.01) v += z * z * T.pdf(z) * 0.01;
  assert.ok(Math.abs(v - 1) < 0.02);
  assert.ok(Math.abs(T.cdf(T.ppf(0.95)) - 0.95) < 1e-8);
});

test("toque fechado: princípio da reflexão com tendência", () => {
  // P(máx ≥ a) para movimento browniano com tendência μ e volatilidade s.
  const s = 0.01,
    mu = 0.003,
    a = 0.012;
  const exact =
    normCdf((-a + mu) / s) +
    Math.exp((2 * mu * a) / (s * s)) * normCdf((-a - mu) / s);
  const out = distribution(100, 100 * Math.exp(a), s, mu);
  assert.ok(Math.abs(out.touch - exact) < 1e-4);
  assert.ok(Math.abs(out.finish - normCdf((-a + mu) / s)) < 1e-6);
  const down = distribution(100, 100 * Math.exp(-a), s, -mu);
  assert.ok(Math.abs(down.touch - exact) < 1e-4);
});

test("caudas grossas elevam alvos distantes e quantis são ordenados", () => {
  const n = distribution(100, 104, 0.01, 0);
  const t = distribution(100, 104, 0.01, 0, 4.5);
  assert.ok(t.finish > n.finish && t.touch > n.touch);
  assert.equal(t.q.length, QUANTILES.length);
  for (let i = 1; i < t.q.length; i++) assert.ok(t.q[i] >= t.q[i - 1]);
  assert.ok(Math.abs(t.q[9] - t.median) < 0.011);
  assert.equal(n.nu, NORMAL_NU);
});

test("Garman-Klass recupera a volatilidade de uma trajetória sintética", () => {
  const end = Date.parse("2026-12-12T12:00Z");
  const bars = gbm(600, 0.004, end);
  const candles = aggregate(bars);
  assert.ok(candles.length >= 110);
  const gk = realized(candles, true, 1000)!;
  const cc = realized(candles, false, 1000)!;
  assert.ok(Math.abs(Math.sqrt(gk.hourVar) / 0.004 - 1) < 0.12);
  assert.ok(Math.abs(Math.sqrt(cc.hourVar) / 0.004 - 1) < 0.25);
  assert.ok(Math.abs(gk.kurtosis) < 1.5);
  // Lacunas não viram retornos de 5 minutos.
  const gap = aggregate([...bars.slice(0, 100), ...bars.slice(200)]);
  assert.ok(gap.every((c, i) => i === 0 || c.time - gap[i - 1].time >= 300000));
  assert.equal(realized(candles.slice(0, 20), true), null);
});

test("estrutura a termo, implícita e normalização por horas de sessão", () => {
  assert.ok(Math.abs(termVar(4, 1, 1e-6) - 4) < 1e-4);
  assert.ok(Math.abs(termVar(4, 1, 1e6) - 1) < 1e-3);
  assert.ok(termVar(4, 1, 12) < 4 && termVar(4, 1, 12) > 1);
  assert.ok(Math.abs(impliedHourVar(20, 5900) - (0.04 * 0.8) / 5900) < 1e-15);
  // Sexta → segunda no ouro conta 23 horas de sessão, não 72 horas corridas.
  const fri = Date.parse("2026-12-11T11:00Z"),
    mon = Date.parse("2026-12-14T11:00Z");
  const rs = dailyReturns(
    [
      { time: fri, value: 100 },
      { time: mon, value: 101 },
    ],
    (a, b) => tradingHours(a, (b - a) / 60000),
  );
  assert.equal(rs[0].hours, 23);
  assert.equal(pooledHourVar(rs), null);
  assert.equal(
    seasonal(undefined, 0, () => 0, fri, 1),
    1,
  );
});

test("perfil intradiário escala horizontes curtos e encolhe com poucos dias", () => {
  const profile = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    v: hour >= 8 && hour < 11 ? 4 : 1,
    n: 100,
  }));
  const at = (iso: string) => Date.parse(iso);
  const hourOf = (t: number) => new Date(t).getUTCHours();
  const calm = seasonal(profile, 30, hourOf, at("2026-12-10T07:00Z"), 0.5);
  const busy = seasonal(profile, 30, hourOf, at("2026-12-10T08:00Z"), 0.5);
  assert.ok(busy > 1 && Math.abs(calm - 1) < 1e-9);
  const few = seasonal(profile, 3, hourOf, at("2026-12-10T08:00Z"), 0.5);
  assert.ok(few < busy && few > 1);
  assert.equal(seasonal(profile, 30, hourOf, at("2026-12-10T08:00Z"), 48), 1);
});

test("FOMC e indicadores agendados viram saltos; priori sem dados", () => {
  const jumps = jumpVariances("XAUUSD", [], [], null);
  assert.equal(jumps.FOMC.sd, priors.XAUUSD.FOMC);
  const start = fomc[0] - H;
  const data: Reports = {
    BLS: {
      state: "ok",
      checked: start,
      items: [
        {
          agency: "BLS",
          title: "Consumer Price Index",
          time: start + 30 * 60000,
          url: "",
          tag: "CPI",
        },
        {
          agency: "BLS",
          title: "Consumer Price Index",
          time: start + 31 * 60000,
          url: "",
          tag: "CPI",
        },
      ],
    },
    BEA: { state: "offline", checked: null, items: [] },
    Fed: { state: "ok", checked: start, items: [] },
  };
  const shocks = upcoming(data, start, start + 2 * H, jumps);
  assert.deepEqual(
    shocks.map((s) => s.kind),
    ["CPI", "FOMC"],
  );
  assert.equal(upcoming(data, start, start + 10 * 60000, jumps).length, 0);
});

test("calibração empírica dos saltos encolhe para a priori", () => {
  const day = 24 * H;
  const returns = Array.from({ length: 60 }, (_, i) => ({
    from: i * day,
    to: (i + 1) * day,
    r: i % 10 === 0 ? 0.03 : 0.001,
    hours: 23,
  }));
  const past = returns
    .filter((_, i) => i % 10 === 0)
    .map((x) => ({ time: x.from + H, kind: "CPI" as const }));
  const j = jumpVariances("XAUUSD", returns, past, 1e-6);
  assert.equal(j.CPI.n, 6);
  assert.ok(j.CPI.sd > priors.XAUUSD.CPI && j.CPI.sd < 0.03);
  assert.equal(j.PCE.n, 0);
});

test("juros: carregamento por SOFR, EFFR ou T-bill e resumo macro", () => {
  const now = Date.parse("2026-12-12T12:00Z");
  const f = {
    SOFR: { value: 4.15, time: now - 2 * 86400000 },
    EFFR: { value: 4.14, time: now - 2 * 86400000 },
    UST2Y: { value: 4.74, time: now - 86400000 },
    UST10Y: { value: 4.88, time: now - 86400000 },
    TIPS10Y: { value: 2.79, time: now - 86400000 },
  };
  assert.deepEqual(carry(f, now), { rate: 0.0415, source: "SOFR" });
  assert.equal(carry({ EFFR: f.EFFR }, now).source, "EFFR");
  assert.equal(
    carry({ SOFR: { value: 4, time: now - 30 * 86400000 } }, now).rate,
    0,
  );
  const m = macro(f, now);
  assert.ok(Math.abs(m.breakeven10! - 2.09) < 1e-9);
  assert.ok(Math.abs(m.curve2s10s! - 0.14) < 1e-9);
  assert.ok(m.nextFomc! > now);
});

test("motor completo: BTC no sábado, fallback implícito e ausência de dados", () => {
  const now = Date.parse("2026-12-12T12:00:30Z");
  const end = Math.floor(now / 60000) * 60000;
  const base = {
    asset: "BTCUSD" as const,
    start: 48000,
    now,
    minutes: 30,
    active: 0.5,
    range: true,
    daily: [],
    hoursBetween: (a: number, b: number) => (b - a) / H,
    hourOf: (t: number) => new Date(t).getUTCHours(),
    data: null,
    factors: {
      DVOL: { value: 60, time: now - H },
      SOFR: { value: 4.15, time: now - 86400000 },
    },
  };
  const full = model({ ...base, bars: gbm(400, 0.004, end) })!;
  assert.equal(full.direct, true);
  assert.equal(full.estimator, "Garman-Klass");
  assert.ok(full.drift > 0 && full.drift < 1e-5);
  assert.ok(full.nu > 4 && full.sigma > 0);
  const implied = model({ ...base, bars: [] })!;
  assert.equal(implied.direct, false);
  const expected = Math.sqrt(((0.6 ** 2 * 0.8) / 8760) * 0.5);
  assert.ok(Math.abs(implied.sigma - expected) < 1e-9);
  assert.equal(model({ ...base, bars: [], factors: {} }), null);
  // Velas antigas (mais de 15 min) não contam como curto prazo.
  const old = model({ ...base, bars: gbm(400, 0.004, end - 30 * 60000) })!;
  assert.equal(old.direct, false);
  const out = distribution(48000, null, full.sigma, full.m, full.nu);
  assert.equal(out.goal, Number(out.median.toFixed(2)));
  assert.ok(out.touch >= out.finish && out.inside > 0 && out.inside < 1);
});

test("curtose em excesso da normal é próxima de zero", () => {
  const r = rng(3);
  const xs = Array.from(
    { length: 20000 },
    () => Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r()),
  );
  assert.ok(Math.abs(excessKurtosis(xs)) < 0.15);
});

test("take e stop: barreira dupla contra fórmulas exatas", async () => {
  const { trade } = await import("../lib/quant/barrier");
  // Prazo longo, sem tendência: P(take) = |L| / (U − L) em log-preço.
  const inf = trade(100, 100 * Math.exp(0.02), 100 * Math.exp(-0.06), 1, 0);
  assert.ok(Math.abs(inf.takeFirst - 0.75) < 2e-3);
  assert.ok(inf.neither < 1e-3);
  // Stop distante: volta à fórmula de toque de uma barreira, com tendência.
  const s = 0.01,
    mu = 0.003,
    a = 0.012;
  const exact =
    normCdf((-a + mu) / s) + Math.exp((2 * mu * a) / (s * s)) * normCdf((-a - mu) / s);
  const one = trade(100, 100 * Math.exp(a), 100 * Math.exp(-1), s, mu);
  assert.ok(Math.abs(one.takeFirst - exact) < 2e-3);
  // Venda espelha a compra.
  const short = trade(100, 100 * Math.exp(-0.01), 100 * Math.exp(0.5), 0.01, 0);
  assert.equal(short.side, "venda");
  assert.ok(Math.abs(short.takeFirst - 0.3173) < 2e-3);
  // Sem vantagem (preço martingal), a expectativa é ~0 qualquer que seja o take/stop.
  const r = trade(48000, 48300, 47800, 0.004, -(0.004 ** 2) / 2);
  assert.ok(Math.abs(r.expected) < 0.5);
  assert.ok(Math.abs(r.takeFirst + r.stopFirst + r.neither - 1) < 1e-9);
  assert.ok(r.profit >= r.takeFirst && r.profit <= 1);
  assert.equal(r.breakeven, 200 / 500);
  assert.throws(() => trade(100, 101, 100.5, 0.01, 0));
});

test("Sniper: sem vantagem não entra; tendência persistente vira compra", async () => {
  const { plan } = await import("../lib/quant/sniper");
  const r = rng(5);
  const z = () => Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r());
  const make = (phi: number, drift: number) => {
    let p = 100,
      prev = 0;
    return Array.from({ length: 300 }, (_, i) => {
      const ret = drift + phi * prev + 0.001 * z();
      prev = ret;
      const open = p;
      p *= Math.exp(ret);
      return {
        time: (i + 1) * 60000,
        open,
        close: p,
        high: Math.max(open, p) * 1.0002,
        low: Math.min(open, p) * 0.9998,
      };
    });
  };
  const flat = plan(100, make(0, 0), 0.004, 0, 0.0004, []);
  assert.equal(flat.grade, "C");
  assert.ok(flat.take && flat.stop && flat.trade);
  assert.ok(flat.trade!.reward >= 0.5 && flat.trade!.reward <= 3);
  assert.equal(flat.evaluated, 128);
  const up = make(0.3, 0.0004);
  const trend = plan(up.at(-1)!.close, up, 0.004, 0, 0, []);
  assert.ok(trend.ic.raw > 0);
  assert.equal(trend.decision, "compra");
  assert.equal(trend.grade, "A");
  assert.ok(trend.take! > up.at(-1)!.close && trend.stop! < up.at(-1)!.close);
  const event = plan(up.at(-1)!.close, up, 0.004, 0, 0, [
    { time: 1, kind: "FOMC", title: "", sd: 0.01, n: 0 },
  ]);
  assert.equal(event.grade, "B");
});

test("operação sem prazo: fórmula fechada bate com a barreira dupla de prazo longo", async () => {
  const { openTrade, trade } = await import("../lib/quant/barrier");
  const o = openTrade(100, 101, 99, 0.01, 0.002, 1);
  const f = trade(100, 101, 99, 0.1, 0.2);
  assert.ok(Math.abs(o.takeFirst - f.takeFirst) < 2e-3);
  assert.equal(o.neither, 0);
  const flat = openTrade(100, 100 * Math.exp(0.02), 100 * Math.exp(-0.06), 0.01, 0, 2);
  assert.ok(Math.abs(flat.takeFirst - 0.75) < 1e-9);
  // Sem tendência: E[τ] = a·b/σ² unidades da escala.
  assert.ok(Math.abs(flat.hours - ((0.02 * 0.06) / 0.0001) * 2) < 1e-6);
});
