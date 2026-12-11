import test from "node:test";
import assert from "node:assert/strict";
import { calendar, rss } from "../lib/parsers";
import { parse, suggest, period, status } from "../lib/commands";
import { reports } from "../lib/data";
import { DateTime } from "luxon";
import { zone } from "../lib/config";
const item =
  "<item><title>Board&#39;s Statement</title><pubDate>Wed, 9 Dec 2026 19:00:00 GMT</pubDate><link>https://www.federalreserve.gov/test</link></item>";
const xml = "<rss><channel>" + item + item + "</channel></rss>";
const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
SUMMARY:Consumer Price In
 dex
DTSTART;TZID=America/New_York:20260306T083000
END:VEVENT
BEGIN:VEVENT
SUMMARY:Personal Income and Outlays
DTSTART;TZID=America/New_York:20260309T083000
END:VEVENT
BEGIN:VEVENT
SUMMARY:Gross Domestic Product
DTSTART;VALUE=DATE-TIME:20260310T123000Z
END:VEVENT
END:VCALENDAR`;
test("RSS deduplicado, publicação e validação", () => {
  const entries = rss(xml);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].title, "Board's Statement");
  assert.equal(status(entries[0], Date.now()), "Publicado pela fonte");
  assert.throws(() =>
    rss(xml.replaceAll("www.federalreserve.gov", "example.org")),
  );
  assert.throws(() => calendar("<html/>", "BLS"));
});
test("ICS, horário de verão americano, data local e semana", () => {
  const entries = calendar(ics, "BLS");
  assert.deepEqual(
    entries.map((e) => DateTime.fromMillis(e.time, { zone }).toFormat("HH:mm")),
    ["10:30", "09:30", "09:30"],
  );
  assert.deepEqual(
    entries.map((e) => e.tag),
    ["CPI", "PCE", "PIB"],
  );
  const now = Date.parse("2026-03-10T01:00Z");
  assert.equal(period(entries, now, "Hoje").length, 1);
  assert.equal(period(entries, now, "Semana").length, 2);
  assert.equal(status(entries[0], now), "Horário previsto passou");
});
test("lista explícita", () => {
  assert.equal(parse(" AGENDA   Hoje "), "agenda hoje");
  assert.equal(parse("ouro && echo"), undefined);
  assert.ok(suggest("fed").includes("feed fed"));
});
test("falhas isoladas e cache anterior", async () => {
  const store = {
    get: async (key: string) =>
      key.endsWith("BLS")
        ? { checked: Date.now() - 360000, items: calendar(ics, "BLS") }
        : null,
    set: async () => {},
  };
  const data = await reports(store, async (url) =>
    String(url).includes("federalreserve")
      ? new Response(xml)
      : new Response("", { status: 503 }),
  );
  assert.equal(data.Fed.state, "ok");
  assert.equal(data.BEA.state, "offline");
  assert.equal(data.BLS.state, "stale");
  assert.equal(data.BLS.items.length, 3);
});
