import { test } from "node:test";
import assert from "node:assert/strict";
import { allRecords, sheetRows } from "../lib/excel";
import type { Row } from "../components/History";
const r: Row = {
  first_hit_at: "2026-12-11T16:01:00Z",
  time: Date.parse("2026-12-11T16:00:00Z"),
  ends_at: "2026-12-11T17:00:00Z",
  minutes: 60,
  mode: "manual",
  asset: "BTCUSD",
  state: "hit",
  start: 48000,
  goal: 48100,
  probability: 0.72,
  low: 0,
  high: 0,
  observed_price: 48101,
  observed_at: "2026-12-11T16:01:00Z",
};
test("Excel inclui todas as páginas, separa os ativos e preserva valores BRT", async () => {
  const rows = await allRecords("all", async (page) => ({
    count: 13,
    items: page
      ? [
          {
            ...r,
            asset: "XAUUSD",
            mode: "auto",
            first_hit_at: null,
            touch: null,
          },
        ]
      : Array(12).fill(r),
  }));
  const [gold, btc] = sheetRows(rows);
  assert.equal(btc.data.length, 13);
  assert.equal(gold.data.length, 2);
  assert.equal(gold.data[1][3], null);
  assert.deepEqual(gold.data[1][14], { value: 0.72, format: "0.0%" });
  assert.deepEqual(btc.data[1][8], { value: 1 / 1440, format: "[h]:mm:ss" });
  assert.deepEqual(btc.data[1][0], {
    value: Date.parse("2026-12-11T13:00Z") / 86400000 + 25569,
    format: "dd/mm/yyyy hh:mm:ss",
  });
  await assert.rejects(
    allRecords("manual", async (page) => ({
      count: 13,
      items: page ? [] : Array(12).fill(r),
    })),
  );
});
