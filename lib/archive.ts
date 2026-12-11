import { getVercelOidcToken } from "@vercel/oidc";
import type { Quote } from "./forecast";
const endpoint =
  "https://gxmnvcnsegbysfqzwdgv.supabase.co/functions/v1/terminal-history";
async function invoke(body: unknown) {
  if (process.env.VERCEL_ENV !== "production") return null;
  const token = await getVercelOidcToken();
  const res = await fetch(endpoint, {
    method: "POST",
    cache: "no-store",
    redirect: "error",
    headers: {
      authorization: "Bearer " + token,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) {
    console.warn("Terminal history", res.status);
    return null;
  }
  return res.json();
}
export async function history(): Promise<Quote[]> {
  const rows = await invoke({ action: "history" }).catch(() => null);
  if (!Array.isArray(rows)) return [];
  return rows
    .reverse()
    .map((r) => ({ price: r.price, time: Date.parse(r.observed_at) }))
    .filter(
      (q) => Number.isFinite(q.time) && Number.isFinite(q.price) && q.price > 0,
    );
}
export async function archive(inputs: unknown, result: unknown) {
  const r = await invoke({ action: "save", inputs, result }).catch(() => null);
  return r?.saved === true;
}
