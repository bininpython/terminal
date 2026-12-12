import { test } from "node:test";
import assert from "node:assert/strict";
import { candles, minuteBars } from "../lib/btc";
import { numberInput } from "../lib/display";
import { warning } from "../lib/forecast";
test("BTC usa apenas velas fechadas válidas e deduplicadas", () => {
  const c = [600, 10, 20, 17, 15];
  assert.deepEqual(
    candles([c, c, [900, 1, 2, 1, 2], [0, 4, 8, 6, 12]], 300, 910000),
    [{ time: 900000, price: 15 }],
  );
});
test("BTC negocia no sábado sem usar o calendário de ouro", () => {
  const now = Date.parse("2026-12-12T12:00Z");
  const ticks = Array.from({ length: 40 }, (_, i) => ({
    time: now - (39 - i) * 300000,
    price: 48000 + Math.sin(i),
  }));
  assert.equal(warning(ticks[39], now, 30, true), "");
  assert.equal(numberInput("48.123,45"), 48123.45);
  assert.equal(numberInput("48123.45"), 48123.45);
});
test("velas de 1 minuto do fallback respeitam mínima ≤ fechamento ≤ máxima", () => {
  const now = 1_800_000_000_000;
  const t = Math.floor(now / 60000) * 60 - 120;
  const bars = minuteBars(
    [
      [t, 10, 12, 11, 11.5],
      [t + 60, 10, 12, 11, 13],
      [t + 1, 10, 12, 11, 11],
      [t + 600, 10, 12, 11, 11],
    ],
    now,
  );
  assert.deepEqual(bars, [
    { time: (t + 60) * 1000, close: 11.5, high: 12, low: 10 },
  ]);
});
