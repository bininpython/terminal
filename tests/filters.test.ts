import { test } from "node:test";
import assert from "node:assert/strict";
import { align, frequencies } from "../lib/gold";
import { filtered, empty } from "../components/Filters";
import { portuguese } from "../lib/pt";
import type { Entry } from "../lib/types";
test("ouro em USD alinha datas e conta variações com condição anterior", () => {
  const gold = [10, 11, 12, 9, 9, 15].map((cena, i) => ({
    data: "2026-01-0" + (i + 1),
    cena,
  }));
  const fx = {
    code: "USD",
    rates: gold.slice(0, 5).map((p) => ({ effectiveDate: p.data, mid: 2 })),
  };
  const points = align(gold, fx);
  assert.equal(points.length, 5);
  assert.equal(points[0].value, 5);
  assert.deepEqual(frequencies(points, 4, 0), {
    total: 4,
    up: 2,
    down: 1,
    flat: 1,
  });
  assert.deepEqual(frequencies(points, 3, 1), {
    total: 2,
    up: 1,
    down: 1,
    flat: 0,
  });
});
test("filtros em português e limites inclusivos de Brasília", () => {
  const e: Entry = {
    agency: "Fed",
    url: "",
    tag: "Fed",
    time: Date.parse("2026-12-10T02:59:59Z"),
    title: "Minutes of the Federal Open Market Committee, October 27-28, 2026",
  };
  assert.match(portuguese(e), /27 e 28 de outubro/);
  const criteria = {
    ...empty,
    q: "ata outubro",
    from: "2026-12-09",
    to: "2026-12-09",
    kind: "Atas",
  };
  assert.deepEqual(filtered([e, { ...e, time: e.time + 1000 }], criteria, 0), [
    e,
  ]);
  assert.equal(filtered([e], { ...criteria, kind: "Projeções" }, 0).length, 0);
  assert.equal(filtered([e], { ...criteria, q: "minutes" }, 0).length, 1);
});
