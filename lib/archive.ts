import { getVercelOidcToken } from "@vercel/oidc";
import { cookies } from "next/headers";
import { createHash, randomBytes } from "node:crypto";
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
  const reduced: Quote[] = [];
  const observations = rows
    .reverse()
    .map((r) => ({ price: r.price, time: Date.parse(r.observed_at) }))
    .filter(
      (q: Quote) =>
        Number.isFinite(q.time) && Number.isFinite(q.price) && q.price > 0,
    );
  for (const q of observations)
    if (!reduced.length || q.time - reduced.at(-1)!.time >= 270000)
      reduced.push(q);
  return reduced;
}
export async function archive(
  inputs: unknown,
  result: unknown,
  viewer: string,
) {
  const r = await invoke({ action: "save", inputs, result, viewer }).catch(
    () => null,
  );
  return r?.saved === true;
}
export async function draft(inputs: unknown, result: unknown, viewer: string) {
  const r = await invoke({ action: "draft", inputs, result, viewer }).catch(
    () => null,
  );
  return r?.draftId ?? null;
}
export async function confirmDraft(draftId: string, viewer: string) {
  const r = await invoke({ action: "confirm", draftId, viewer }).catch(
    () => null,
  );
  return r?.saved;
}
export async function viewer() {
  const jar = await cookies();
  let value = jar.get("aurum_id")?.value;
  if (!value || !/^[a-f0-9]{64}$/.test(value)) {
    value = randomBytes(32).toString("hex");
    jar.set("aurum_id", value, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.VERCEL === "1",
      path: "/",
      maxAge: 31536000,
    });
  }
  return createHash("sha256").update(value).digest("hex");
}
export async function logPage(
  viewer: string,
  symbol: string,
  kind: string,
  pg: number,
) {
  return invoke({ action: "log", viewer, symbol, kind, pg }).catch(() => null);
}
export async function scoreboard() {
  return invoke({ action: "board" }).catch(() => null);
}
