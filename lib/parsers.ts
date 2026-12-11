import { XMLParser, XMLValidator } from "fast-xml-parser";
import { DateTime } from "luxon";
import { sources } from "./config";
import type { Agency, Entry } from "./types";

function official(link: unknown, agency: Agency) {
  if (typeof link !== "string") return;
  try {
    const url = new URL(link);
    if (
      url.origin === new URL(sources[agency].home).origin &&
      !url.username &&
      !url.password
    )
      return url.href;
  } catch {}
}
function valid(entries: Entry[]) {
  if (!entries.length) throw Error("Sem registros válidos");
  return entries;
}
export function rss(xml: string) {
  if (/<!DOCTYPE/i.test(xml) || XMLValidator.validate(xml) !== true)
    throw Error("XML inválido");
  const items = new XMLParser({
    parseTagValue: false,
    htmlEntities: true,
  }).parse(xml)?.rss?.channel?.item;
  const unique = new Map<string, Entry>();
  for (const item of [items].flat()) {
    const url = official(item?.link, "Fed");
    const time = Date.parse(item?.pubDate);
    if (
      !url ||
      !Number.isFinite(time) ||
      typeof item.title !== "string" ||
      !item.title.trim()
    )
      continue;
    unique.set(url, {
      url,
      title: item.title.trim(),
      time,
      agency: "Fed",
      tag: "Fed",
    });
  }
  return valid([...unique.values()].sort((a, b) => b.time - a.time));
}
function tag(title: string) {
  if (/\bCPI\b|consumer price index/i.test(title)) return "CPI";
  if (/\bPPI\b|producer price index/i.test(title)) return "PPI";
  if (
    /\bPCE\b|personal income and outlays|personal consumption expenditures/i.test(
      title,
    )
  )
    return "PCE";
  if (/\bGDP\b|gross domestic product/i.test(title)) return "PIB";
  if (/employment situation|payroll|job openings/i.test(title))
    return "Emprego";
  return "";
}
export function calendar(raw: string, agency: "BEA" | "BLS") {
  const data = raw.replace(/\r?\n[ \t]/g, "").replace(/\r/g, "");
  if (
    !data.trim().startsWith("BEGIN:VCALENDAR") ||
    !data.trim().endsWith("END:VCALENDAR")
  )
    throw Error("ICS inválido");
  const zone = data.match(/^X-WR-TIMEZONE:(.+)$/m)?.[1] || "America/New_York";
  const events = new Map<string, Entry>();
  for (const [block] of data.matchAll(/^BEGIN:VEVENT\n[\s\S]*?^END:VEVENT/gm)) {
    if (/^STATUS:CANCELLED/m.test(block)) continue;
    const title = block
      .match(/^SUMMARY(?:;[^:]*)?:(.+)$/m)?.[1]
      .replace(/\\([,;\\])/g, "$1")
      .replace(/\\n/gi, " ")
      .trim();
    const date = block.match(/^DTSTART([^:]*):(\d{8}T\d{6}Z?)$/m);
    if (!title || !date) continue;
    const tz = date[1].match(/TZID="?([^";]+)/)?.[1] || zone;
    const time = DateTime.fromISO(date[2], {
      zone: /^(Eastern Standard Time|US\/Eastern|EST5EDT)$/i.test(tz)
        ? "America/New_York"
        : tz,
      setZone: true,
    }).toMillis();
    if (!Number.isFinite(time)) continue;
    const url =
      official(
        block.match(/^URL(?:;[^:]*)?:(.+)$/m)?.[1] ||
          block.match(/https:\/\/www\.(?:bls|bea)\.gov\/[^\\\s]+/)?.[0],
        agency,
      ) || sources[agency].home;
    events.set(time + title, { time, title, url, agency, tag: tag(title) });
  }
  return valid(
    [...events.values()].sort(
      (a, b) => a.time - b.time || Number(!!b.tag) - Number(!!a.tag),
    ),
  );
}
