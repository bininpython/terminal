import { test } from "node:test";
import assert from "node:assert/strict";
import { candles } from "../lib/btc";
import { numberInput } from "../lib/display";
import { estimate, warning } from "../lib/forecast";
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
  assert.equal(estimate([], ticks, null, now, 30, true)?.direct, true);
  assert.equal(estimate([], ticks, null, now, 30), null);
  assert.equal(numberInput("48.123,45"), 48123.45);
  assert.equal(numberInput("48123.45"), 48123.45);
});
