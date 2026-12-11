import { getCache } from "@vercel/functions";
import { sources, agencies } from "./config";
import { calendar, rss } from "./parsers";
import type { Agency, Report, Reports } from "./types";

type Store = {
  get: (key: string) => Promise<unknown>;
  set: (
    key: string,
    value: Report,
    options: { ttl: number },
  ) => Promise<unknown>;
};
export async function readSource(
  agency: Agency,
  store: Store,
  request = fetch,
): Promise<Report> {
  const key = "macro-v1-" + agency;
  const last = (await store.get(key).catch(() => null)) as Report | null;
  if (last?.checked && Date.now() - last.checked < 300000) return last;
  try {
    const res = await request(sources[agency].url, {
      cache: "no-store",
      signal: AbortSignal.timeout(8500),
      redirect: "error",
      headers: {
        "User-Agent":
          "AurumTerminal/1.0 (+https://github.com/bininpython/terminal)",
      },
    });
    if (!res.ok || !res.body) throw Error("HTTP " + res.status);
    const reader = res.body.getReader(),
      decoder = new TextDecoder();
    let raw = "",
      size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((size += value.byteLength) > 3000000) {
        await reader.cancel();
        throw Error("Limite excedido");
      }
      raw += decoder.decode(value, { stream: true });
    }
    raw += decoder.decode();
    const items = agency === "Fed" ? rss(raw) : calendar(raw, agency);
    const report: Report = { items, state: "ok", checked: Date.now() };
    await store.set(key, report, { ttl: 86400 }).catch(() => undefined);
    return report;
  } catch (error) {
    console.warn(
      agency,
      error instanceof Error ? error.message : "indisponível",
    );
    return last?.checked
      ? { ...last, state: "stale" }
      : { items: [], state: "offline", checked: null };
  }
}
export async function reports(store: Store = getCache(), request = fetch) {
  return Object.fromEntries(
    await Promise.all(
      agencies.map(async (a) => [a, await readSource(a, store, request)]),
    ),
  ) as Reports;
}
