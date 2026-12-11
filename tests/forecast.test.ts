import { horizon, tradingHours } from "../lib/forecast";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  quote,
  estimate,
  hour,
  simulate,
  warning,
  collect,
} from "../lib/forecast";
import type { Reports, Entry } from "../lib/types";
const now = Date.parse("2026-11-10T14:00Z");
const points = Array.from({ length: 121 }, (_, i) => ({
  date: new Date(now - (121 - i) * 24 * hour).toISOString().slice(0, 10),
  value: 80 + Math.sin(i),
}));
test("barreiras de um desvio padrão, duas direções, com referência analítica", () => {
  for (const dir of [1, -1]) {
    const r = simulate(100, 100 * Math.exp(dir * 0.001), 0.001);
    assert.ok(Math.abs(r.touch - 0.31731) < 0.01);
    assert.ok(Math.abs(r.finish - 0.15866) < 0.01);
    assert.ok(r.touch >= r.finish);
    assert.ok(Math.abs(r.median - 100) < 0.003);
    assert.ok(r.low < r.median && r.median < r.high);
  }
  assert.throws(() => simulate(100, 100, 0.002));
  assert.throws(() => simulate(100, -1, 0.002));
});
test("toque em dez barreiras com tendência logarítmica zero", () => {
  // Princípio da reflexão: P(máximo >= z) = 2 * (1 - Phi(z)).
  const sigma = 0.01;
  for (const [z, probability] of [
    [0.25, 0.802587],
    [0.5, 0.617075],
    [1, 0.317311],
    [1.5, 0.133614],
    [2, 0.0455],
  ]) {
    for (const side of [1, -1]) {
      const target = 100 * Math.exp(side * z * sigma);
      const result = simulate(100, target, sigma, sigma ** 2 / 2);
      assert.ok(Math.abs(result.touch - probability) < 0.003);
    }
  }
});
test("horário de rede, identificação do ativo e defasagem", () => {
  const raw = {
    price: 3300,
    updatedAt: new Date(now).toISOString(),
    symbol: "XAU",
    currency: "USD",
  };
  const q = quote(raw);
  assert.equal(warning(q, now), "");
  assert.ok(warning(q, now + hour));
  assert.ok(warning(q, now - 60000));
  assert.ok(warning({ ...q, time: now + 4 * 24 * hour }, now + 4 * 24 * hour));
  assert.throws(() => quote({ ...raw, symbol: "XAG" }));
  assert.throws(() => quote({ ...raw, price: NaN }));
  assert.equal(collect([q], { ...q, time: now + 60000 }).length, 1);
});
test("troca a aproximação diária por amostras contínuas e rejeita lacunas", () => {
  const ticks = Array.from({ length: 37 }, (_, i) => ({
    time: now - (36 - i) * 300000,
    price: 3200 + Math.sin(i),
  }));
  assert.equal(estimate(points, ticks, null, now)?.direct, true);
  ticks.splice(30, 1);
  assert.equal(estimate(points, ticks, null, now)?.direct, false);
  assert.equal(estimate([], ticks, null, now), null);
});
test("contexto por agência, deduplicação e exclusão de Fed futuro e fonte vencida", () => {
  const item: Entry = {
    time: now - 1000,
    title: "statement",
    agency: "Fed",
    tag: "Fed",
    url: "",
  };
  const entries = points
    .slice(0, 15)
    .map((p) => ({ ...item, time: Date.parse(p.date + "T14:00Z") }));
  const empty = { state: "offline" as const, items: [], checked: null };
  const data: Reports = {
    BEA: empty,
    BLS: empty,
    Fed: {
      items: [...entries, ...entries, { ...item, time: now + 1000 }],
      state: "ok",
      checked: now,
    },
  };
  assert.equal(estimate(points, [], data, now)?.adjusted, false);
  data.Fed.items.push(item);
  const result = estimate(points, [], data, now);
  assert.equal(result?.comparable, 15);
  assert.equal(result?.adjusted, true);
  data.Fed.state = "stale";
  assert.equal(estimate(points, [], data, now)?.adjusted, false);
});
test("prazo manual, janela automática fixa e pausas de mercado", () => {
  assert.equal(horizon("manual", 3, "sem"), 30240);
  assert.equal(horizon("manual", 4, "d"), 5760);
  assert.equal(horizon("manual", 2, "h"), 120);
  assert.equal(horizon("auto", 5, "sem"), 30);
  assert.throws(() => horizon("manual", 53, "sem"));
  assert.throws(() => horizon("manual", 1.5, "h"));
  assert.equal(tradingHours(now, 30), 0.5);
  assert.equal(tradingHours(now, 1440), 23);
  assert.equal(tradingHours(now, 10080), 115);
  assert.equal(tradingHours(now + 4 * 24 * hour, 30), 0);
  const p = simulate(3000, 3003, 0.001);
  assert.equal(p.up + p.down, 1);
  assert.ok(p.inside > 0.66 && p.inside < 0.7);
});
test("auto usa a mediana exibida como barreira, nas duas direções", () => {
  for (const drift of [-0.003, 0.003]) {
    const auto = simulate(48020.55, null, 0.004, drift);
    assert.equal(auto.goal, Number(auto.median.toFixed(2)));
    const manual = simulate(48020.55, auto.goal, 0.004, drift);
    assert.equal(auto.touch, manual.touch);
    assert.ok(auto.touch > auto.finish && auto.touch <= 1);
    assert.notEqual(auto.touch, auto.inside);
  }
  assert.equal(simulate(100, null, 0.0000001).touch, 1);
});
